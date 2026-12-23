import fs from 'node:fs';
import path from 'node:path';
import type { Cheerio } from 'cheerio';
import type { AnyNode } from 'domhandler';
import type { MediaRef, Message, MessageKind, Reaction, Share, ThreadFolder } from '../types.ts';
import { mediaRef, type Source } from '../scan.ts';
import { parseTime } from '../util/time.ts';
import { fixMojibake } from '../util/text.ts';
import { collectMedia, loadHtml } from './dyi-html.ts';

export interface RawThread {
  title: string;
  participants: string[];
  folder: ThreadFolder;
  source: Message['source'];
  dirRel: string;
  photo?: MediaRef; // the chat's picture ("Group photo" in the export)
  messages: Message[]; // oldest first
}

const FOLDERS: Record<string, ThreadFolder> = {
  inbox: 'inbox',
  archived_threads: 'archived',
  filtered_threads: 'filtered',
  message_requests: 'requests',
  e2ee_cutover: 'inbox',
};

const CALL = /\b(call ended|missed (a |your )?(video |audio )?call|started (a |an )?(video |audio )?call|joined the (video )?call|is calling you)\b/i;
// Notes about calls never speak as "I": "I missed a call from mom" is something a person typed.
const TYPED = /^(i|i['’]?m|i['’]?ve|we)\b/i;
const SYSTEM =
  /(named the group|changed the group (name|photo)|left the group|added .+ to the group|removed .+ from the group|set (the|your|his|her|their) nickname|cleared (the|your) nickname|changed the (chat )?theme|set the (quick reaction|emoji)|changed the (quick reaction|emoji)|pinned a message|unpinned a message|You are now connected|created the group|turned (on|off) .{0,30}\b(disappearing messages|vanish mode|encrypt\w+|link sharing|(member|admin) approval|read receipts|message requests)|You can now message and call|joined the group|is waiting for you to accept|replied to your story$|reacted .+ to your message|You missed a call from|made .+ an admin|changed the group description)/i;
// "Liked a message", "Ann reacted 😂 to a message": the export writes a line for each reaction too.
const REACTED = /^(?:.{1,60} )?(?:liked a message|reacted [^\p{L}]+ to (?:a|your) message)\s*$/iu;
const PLACEHOLDER = /^.{0,80}? sent (an attachment|a link|a photo|\d+ photos|a video|a voice message|a GIF|a sticker|a file)\.?$/i;

function classify(text: string | undefined, media: MediaRef[], share: Share | undefined, unsent: boolean, call: string | undefined): MessageKind {
  if (unsent) return 'unsent';
  if (call || (text && CALL.test(text) && !TYPED.test(text) && text.length < 80)) return 'call';
  if (media.length) return 'media';
  if (share?.url) return 'link';
  if (text && SYSTEM.test(text) && text.length < 160) return 'system';
  if (text && REACTED.test(text) && !TYPED.test(text)) return 'system';
  return 'text';
}

function splitReaction(raw: string): { emoji: string; actor: string } {
  const m = raw.trim().match(/^([^\p{L}\p{N}]+?)\s*([\p{L}\p{N}].*)$/u);
  return m ? { emoji: m[1].trim(), actor: m[2].trim() } : { emoji: raw.trim(), actor: '' };
}

// ---------------------------------------------------------------- HTML threads

export function parseHtmlThread(src: Source, dirRel: string, files: string[]): RawThread {
  const source: Message['source'] = src.platform === 'instagram' ? 'instagram' : 'facebook';
  const folderName = dirRel.split('/').slice(-2, -1)[0] ?? 'inbox';
  let title = '';
  let participants: string[] = [];
  let photo: MediaRef | undefined;
  const msgs: Message[] = [];
  // message_1 holds the newest messages, and each page lists newest first.
  for (const file of files) {
    const rel = `${dirRel}/${file}`;
    const $ = loadHtml(src, rel);
    const ctx = { src, pageRel: rel };
    title ||= $('header h1').first().text().trim() || $('title').text().trim();
    const blocks = $('main').first().children('._a6-g').toArray();
    blocks.forEach((b, i) => {
      const block = $(b);
      const h2 = block.children('h2').first().text().trim();
      if (h2.startsWith('Participants:')) {
        // "Participants: A, B, C and D" (the last name is joined with "and").
        participants = h2.replace(/^Participants:\s*/, '').split(/,\s+|\s+and\s+(?=[^,]+$)/).filter(Boolean);
        return;
      }
      const timeText = block.children('footer, ._a6-o').last().text().trim();
      const time = parseTime(timeText, src.zone);
      const body = block.children('._a6-p').first();
      // Blocks without a date are chat details at the top of the page, not messages:
      // "Group photo" (the chat's picture), "Group invitation link: Off", and so on.
      if (!time) {
        if (/photo/i.test(h2) && !photo) {
          const pics: MediaRef[] = [];
          collectMedia($, body as Cheerio<AnyNode>, ctx, pics);
          photo = pics.find((m) => m.kind === 'image');
        }
        return;
      }
      const cells = body.children().first().children();
      const textEl = cells.eq(1);
      const unsent = /This message was unsent/i.test(textEl.text());
      textEl.find('br').replaceWith('\n');
      let text: string | undefined = unsent ? undefined : textEl.text().replace(/[ \t]+\n/g, '\n').trim() || undefined;

      const shareEl = cells.eq(2);
      let share: Share | undefined;
      if (shareEl.text().trim() || shareEl.find('a').length) {
        const url = shareEl.find('a[href]').first().attr('href');
        const leafs = shareEl.find('div').toArray().filter((d) => !$(d).children('div').length).map((d) => $(d).text().trim()).filter((t) => t && t !== url);
        share = { url, title: leafs.length > 1 ? leafs[0] : undefined, text: leafs.length > 1 ? leafs.slice(1).join('\n') : leafs[0] };
        if (text && url && text === url) text = undefined;
      }

      const media: MediaRef[] = [];
      collectMedia($, body as Cheerio<AnyNode>, ctx, media);

      const reactions: Reaction[] = [];
      body.find('ul._a6-q li').each((_, li) => {
        const span = $(li).children('span').first();
        const when = span.children('span').text().trim();
        const raw = span.contents().filter((_, n) => n.type === 'text').text();
        reactions.push({ ...splitReaction(raw), time: when ? parseTime(when, src.zone) : undefined });
      });

      const call = body.find('span._idm').first().text().trim() || undefined;
      if (text && PLACEHOLDER.test(text) && (media.length || share)) text = undefined;
      msgs.push({
        id: `${source}:${dirRel}:${file}:${i}`,
        sender: h2,
        time,
        text,
        media,
        reactions,
        share,
        kind: classify(text, media, share, unsent, call),
        callInfo: call,
        source,
      });
    });
  }
  msgs.reverse();
  msgs.sort((a, b) => a.time - b.time);
  return { title, participants, folder: FOLDERS[folderName] ?? 'inbox', source, dirRel, photo, messages: msgs };
}

// ---------------------------------------------------------------- DYI JSON threads

interface DyiJsonMsg {
  sender_name?: string;
  timestamp_ms?: number;
  content?: string;
  photos?: { uri: string }[];
  videos?: { uri: string }[];
  audio_files?: { uri: string }[];
  gifs?: { uri: string }[];
  files?: { uri: string }[];
  sticker?: { uri: string };
  share?: { link?: string; share_text?: string };
  reactions?: { reaction: string; actor: string; timestamp?: number }[];
  call_duration?: number;
  is_unsent?: boolean;
}

export function parseJsonThread(src: Source, dirRel: string, files: string[]): RawThread {
  const source: Message['source'] = src.platform === 'instagram' ? 'instagram' : 'facebook';
  const folderName = dirRel.split('/').slice(-2, -1)[0] ?? 'inbox';
  let title = '';
  let participants: string[] = [];
  let photo: MediaRef | undefined;
  const msgs: Message[] = [];
  for (const file of files) {
    const j = JSON.parse(fs.readFileSync(path.join(src.root, dirRel, file), 'utf8'));
    title ||= fixMojibake(j.title ?? '');
    if (!photo && j.image?.uri) photo = mediaRef(src, j.image.uri, 'image');
    if (!participants.length) participants = (j.participants ?? []).map((p: { name: string }) => fixMojibake(p.name));
    (j.messages as DyiJsonMsg[]).forEach((m, i) => {
      const media: MediaRef[] = [];
      const add = (list: { uri: string }[] | undefined, kind?: MediaRef['kind']) =>
        list?.forEach((x) => x?.uri && media.push(mediaRef(src, x.uri, kind)));
      add(m.photos);
      add(m.videos, 'video');
      add(m.audio_files, 'audio');
      add(m.gifs, 'gif');
      add(m.files, 'file');
      if (m.sticker?.uri) media.push(mediaRef(src, m.sticker.uri, 'sticker'));
      let text = m.content ? fixMojibake(m.content) : undefined;
      const share = m.share?.link ? { url: m.share.link, text: m.share.share_text ? fixMojibake(m.share.share_text) : undefined } : undefined;
      if (text && PLACEHOLDER.test(text) && (media.length || share)) text = undefined;
      const call = m.call_duration !== undefined ? `Duration: ${Math.round(m.call_duration / 60)} minutes` : undefined;
      msgs.push({
        id: `${source}:${dirRel}:${file}:${i}`,
        sender: fixMojibake(m.sender_name ?? ''),
        time: m.timestamp_ms ?? 0,
        text,
        media,
        reactions: (m.reactions ?? []).map((r) => ({ emoji: fixMojibake(r.reaction), actor: fixMojibake(r.actor), time: r.timestamp ? r.timestamp * 1000 : undefined })),
        share,
        kind: classify(text, media, share, !!m.is_unsent, call),
        callInfo: call,
        source,
      });
    });
  }
  msgs.reverse();
  msgs.sort((a, b) => a.time - b.time);
  return { title, participants, folder: FOLDERS[folderName] ?? 'inbox', source, dirRel, photo, messages: msgs };
}

// ---------------------------------------------------------------- Messenger end-to-end encrypted export

interface E2eeMsg {
  isUnsent: boolean;
  media: { uri: string }[];
  reactions: { actor: string; reaction: string }[];
  senderName: string;
  text: string;
  timestamp: number;
  type: string;
  messageId: string;
}

export function parseE2eeThread(src: Source, file: string): RawThread | null {
  const j = JSON.parse(fs.readFileSync(path.join(src.root, file), 'utf8'));
  if (!Array.isArray(j.messages) || !Array.isArray(j.participants)) return null; // e.g. export_report.json
  const messages: Message[] = (j.messages as E2eeMsg[]).map((m, i) => {
    const media = (m.media ?? []).map((x) => mediaRef(src, x.uri));
    const unsent = m.isUnsent || m.type === 'placeholder';
    let text: string | undefined = unsent ? undefined : m.text || undefined;
    let share: Share | undefined;
    if (m.type === 'link' && text) {
      const url = text.match(/https?:\/\/\S+/)?.[0];
      if (url) {
        share = { url };
        const rest = text.replace(url, '').trim();
        text = rest || undefined;
      }
    }
    if (text && PLACEHOLDER.test(text) && (media.length || share)) text = undefined;
    // Shared posts/reels come through as "link" messages with no content at all.
    if (!unsent && !text && !media.length && !share) share = { text: 'Shared content · not included in the export' };
    return {
      id: `e2ee:${file}:${m.messageId ?? i}`,
      sender: m.senderName,
      time: m.timestamp,
      text,
      media,
      reactions: (m.reactions ?? []).map((r) => ({ emoji: r.reaction, actor: r.actor })),
      share,
      kind: classify(text, media, share, unsent, undefined),
      source: 'e2ee',
    };
  });
  messages.sort((a, b) => a.time - b.time);
  return {
    title: String(j.threadName ?? path.basename(file, '.json')).replace(/_\d+$/, ''),
    participants: j.participants,
    folder: 'e2ee',
    source: 'e2ee',
    dirRel: file,
    messages,
  };
}
