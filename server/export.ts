import type { MediaKind, MediaRef, Message, ThreadSummary } from './types.ts';
import { fullDate, fullDateTime, linkify, longDate, splitCode, time } from '../web/util.ts';

// Writes a whole chat as one file you can keep. The text comes out in pieces, so a chat with
// tens of thousands of messages never has to fit in memory at once.

export type ExportFormat = 'html' | 'json' | 'txt';
export const EXPORT_TYPES: Record<ExportFormat, string> = {
  html: 'text/html; charset=utf-8',
  json: 'application/json; charset=utf-8',
  txt: 'text/plain; charset=utf-8',
};

export interface ExportOptions {
  isMe: (name: string) => boolean;
  /** A photo or voice message as a data: address to put inside an HTML file. Undefined: it is only named. */
  embed: (m: MediaRef) => Promise<string | undefined>;
}

// Messages handled at once. Their photos are read side by side, which is much faster than one by one.
const BATCH = 40;
const MEDIA_LABEL: Record<MediaKind, string> = { image: 'Photo', video: 'Video', audio: 'Audio', file: 'File', sticker: 'Sticker', gif: 'GIF' };

/** Where a photo or file is inside data/. The app's own /media/ address means nothing outside the app. */
function mediaPath(m: MediaRef): string {
  if (!m.url.startsWith('/media/')) return m.url;
  const rest = m.url.slice('/media/'.length);
  try {
    return decodeURIComponent(rest);
  } catch {
    return rest;
  }
}

/** The words of a message, or what to write when it has none. */
function words(msg: Message): string | undefined {
  if (msg.text || msg.media.length || msg.share) return msg.text;
  if (msg.kind === 'unsent') return 'Unsent a message';
  if (msg.kind === 'call') return 'Call';
  return 'Attachment not available';
}

const reactions = (msg: Message) => msg.reactions.map((r) => `${r.emoji} ${r.actor}`).join(', ');
const count = (n: number) => `${n.toLocaleString()} message${n === 1 ? '' : 's'}`;

function about(t: ThreadSummary): string {
  const days = t.firstTime && t.lastTime ? ` · ${fullDate(t.firstTime)} – ${fullDate(t.lastTime)}` : '';
  return `${count(t.messageCount)}${days}`;
}

/** The messages in batches, each message marked when it is the first of its day. */
function* batches(messages: Message[]): Generator<{ msg: Message; prev?: Message; newDay: boolean }[]> {
  const day = (t: number) => new Date(t).toDateString();
  for (let i = 0; i < messages.length; i += BATCH) {
    yield messages.slice(i, i + BATCH).map((msg, j) => {
      const prev = messages[i + j - 1];
      return { msg, prev, newDay: !prev || day(prev.time) !== day(msg.time) };
    });
  }
}

// ------------------------------------------------------------ JSON

function* toJson(t: ThreadSummary, messages: Message[]): Generator<string> {
  const iso = (ms: number) => new Date(ms).toISOString();
  yield `{\n  "chat": ${JSON.stringify(t.title)},\n  "app": ${JSON.stringify(t.app)},\n  "participants": ${JSON.stringify(t.participants)},\n  "messages": [`;
  let first = true;
  for (const batch of batches(messages)) {
    let out = '';
    for (const { msg } of batch) {
      const entry = {
        sender: msg.sender,
        time: iso(msg.time),
        kind: msg.kind,
        text: msg.text,
        callInfo: msg.callInfo,
        share: msg.share,
        media: msg.media.length ? msg.media.map((m) => ({ kind: m.kind, name: m.name, path: mediaPath(m) })) : undefined,
        reactions: msg.reactions.length ? msg.reactions.map((r) => ({ emoji: r.emoji, actor: r.actor, time: r.time ? iso(r.time) : undefined })) : undefined,
        source: msg.source,
      };
      out += `${first ? '' : ','}\n${JSON.stringify(entry, null, 2).replace(/^/gm, '    ')}`;
      first = false;
    }
    yield out;
  }
  yield '\n  ]\n}\n';
}

// ------------------------------------------------------------ plain text

function* toText(t: ThreadSummary, messages: Message[]): Generator<string> {
  yield `${t.title}\n${about(t)}\n`;
  for (const batch of batches(messages)) {
    let out = '';
    for (const { msg, newDay } of batch) {
      if (newDay) out += `\n--- ${longDate(msg.time)} ---\n`;
      const body = [
        words(msg),
        msg.callInfo,
        msg.share && [msg.share.title, msg.share.text, msg.share.url].filter(Boolean).join('\n'),
        ...msg.media.map((m) => `[${MEDIA_LABEL[m.kind]}] ${mediaPath(m)}`),
        msg.reactions.length ? `(${reactions(msg)})` : undefined,
      ].filter(Boolean).join('\n');
      // Lines after the first are indented, so it stays clear where the next message starts.
      out += `[${time(msg.time)}] ${msg.kind === 'system' ? '*' : `${msg.sender}:`} ${body.replace(/\n/g, '\n    ')}\n`;
    }
    yield out;
  }
}

// ------------------------------------------------------------ HTML

const ESCAPES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ESCAPES[c]);
const isWeb = (url: string) => /^https?:\/\//i.test(url);

const htmlText = (text: string) =>
  splitCode(text)
    .map((part) =>
      typeof part !== 'string'
        ? `<code${part.block ? ' class="block"' : ''}>${esc(part.code)}</code>`
        : linkify(part).map((p) => (typeof p === 'string' ? esc(p) : `<a href="${esc(p.href)}">${esc(p.text)}</a>`)).join(''),
    )
    .join('');

function htmlMedia(m: MediaRef, src: string | undefined): string {
  if (!src) return `<div class="b note">${MEDIA_LABEL[m.kind]}: ${esc(mediaPath(m))}</div>`;
  if (m.kind === 'audio') return `<audio src="${esc(src)}" controls preload="none"></audio>`;
  return `<img${m.kind === 'sticker' ? ' class="sticker"' : ''} src="${esc(src)}" loading="lazy" alt="${MEDIA_LABEL[m.kind]}">`;
}

const CSS = `:root{color-scheme:light dark}
body{font:15px/1.35 system-ui,sans-serif;max-width:760px;margin:0 auto;padding:24px 16px}
header{text-align:center;margin-bottom:24px}h1{font-size:22px;margin:0}
small,.note,.sys,h2{color:#777}h2{font-size:13px;text-align:center;margin:24px 0 8px}
section{content-visibility:auto;contain-intrinsic-size:auto 600px}
.sys{text-align:center;font-size:13px;margin:8px 0}
.m{display:flex;flex-direction:column;align-items:flex-start;gap:2px;margin:2px 0}.m.me{align-items:flex-end}
.m>strong{font-size:12px;margin:8px 12px 0}.m>small{font-size:11px;margin:0 12px}
.b{max-width:75%;padding:8px 12px;border-radius:18px;background:#8883;white-space:pre-wrap;overflow-wrap:anywhere}
.me .b{background:#0866ff;color:#fff}.b a{color:inherit}.b.note{background:none;border:1px dashed #8888;color:#777;font-size:13px}
img{display:block;max-width:min(340px,75%);max-height:420px;border-radius:14px}img.sticker{width:120px}
code{font-family:ui-monospace,Consolas,monospace;font-size:.9em}code.block{display:block;margin:4px 0}`;

async function* toHtml(t: ThreadSummary, messages: Message[], { isMe, embed }: ExportOptions): AsyncGenerator<string> {
  yield `<!doctype html>
<html>
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width">
<title>${esc(t.title)}</title>
<style>${CSS}</style>
</head>
<body>
<header><h1>${esc(t.title)}</h1><small>${esc(about(t))}</small></header>`;
  for (const batch of batches(messages)) {
    const parts = await Promise.all(
      batch.map(async ({ msg, prev, newDay }) => {
        const day = newDay ? `${prev ? '\n</section>' : ''}\n<section>\n<h2>${esc(longDate(msg.time))}</h2>` : '';
        const when = `title="${esc(fullDateTime(msg.time))}"`;
        const text = words(msg);
        if (msg.kind === 'system') return `${day}\n<div class="sys" ${when}>${esc(text ?? '')}</div>`;
        const { share } = msg;
        const name = newDay || prev?.sender !== msg.sender || prev.kind === 'system' ? `<strong>${esc(msg.sender)}</strong>` : '';
        const body = [
          ...(await Promise.all(msg.media.map(async (m) => htmlMedia(m, await embed(m))))),
          share &&
            `<div class="b">${[
              share.title && `<strong>${esc(share.title)}</strong>`,
              share.text && esc(share.text),
              share.url && (isWeb(share.url) ? `<a href="${esc(share.url)}">${esc(share.url)}</a>` : esc(share.url)),
            ].filter(Boolean).join('\n')}</div>`,
          text && `<div class="b">${htmlText(text)}${msg.callInfo ? `\n${esc(msg.callInfo)}` : ''}</div>`,
        ].filter(Boolean).join('');
        const foot = `<small>${esc([time(msg.time), reactions(msg)].filter(Boolean).join(' · '))}</small>`;
        return `${day}\n<div class="m${isMe(msg.sender) ? ' me' : ''}" ${when}>${name}${body}${foot}</div>`;
      }),
    );
    yield parts.join('');
  }
  yield `${messages.length ? '\n</section>' : ''}\n</body>\n</html>\n`;
}

// ------------------------------------------------------------

export function exportChat(t: ThreadSummary, messages: Message[], format: ExportFormat, opts: ExportOptions): AsyncGenerator<string> | Generator<string> {
  return format === 'json' ? toJson(t, messages) : format === 'txt' ? toText(t, messages) : toHtml(t, messages, opts);
}

/** Like "Alice-Example.html". Letters of every language are kept. */
export function exportName(title: string, format: ExportFormat): string {
  const name = Array.from(title.replace(/[^\p{L}\p{M}\p{N}]+/gu, '-').replace(/^-+|-+$/g, '')).slice(0, 80).join('');
  return `${name || 'chat'}.${format}`;
}
