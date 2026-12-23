import { memo, useContext, useState } from 'react';
import { ChatGalleryContext } from './ChatGallery.tsx';
import { FileText, Maximize2, Phone, PhoneMissed, Video } from 'lucide-react';
import type { Message } from '../../server/types.ts';
import { Avatar } from '../components/Avatar.tsx';
import { Lightbox } from '../components/Lightbox.tsx';
import { fullDateTime, isOnlyEmoji, linkify, needsSeparator, separatorWhen, splitCode, thumb } from '../util.ts';

export type Variant = 'messenger' | 'instagram';

interface Props {
  msg: Message;
  prev?: Message;
  next?: Message;
  mine: boolean;
  isGroup: boolean;
  highlight: boolean;
  /** Being read out loud right now. */
  speaking?: boolean;
  variant: Variant;
  /** Says where the message came from, in its hover text. Defaults to which export it is from. */
  origin?: string;
  /** Where the message sits in the whole chat, counting from 1, shown first in its hover text. */
  number?: number;
  /** Called when the message itself is clicked (not a link, photo or button in it). */
  onSelect?: (msg: Message) => void;
}

const GROUP_GAP = 5 * 60 * 1000;

function sameRun(a: Message | undefined, b: Message | undefined) {
  return !!a && !!b && a.sender === b.sender && Math.abs(a.time - b.time) < GROUP_GAP && a.kind !== 'system' && b.kind !== 'system' && a.kind !== 'call' && b.kind !== 'call';
}

function Text({ text }: { text: string }) {
  return (
    <>
      {splitCode(text).map((part, i) =>
        typeof part !== 'string' ? (
          <code key={i} className={part.block ? 'msg-code block' : 'msg-code'}>{part.code}</code>
        ) : (
          linkify(part).map((p, j) =>
            typeof p === 'string' ? <span key={`${i}-${j}`}>{p}</span> : <a key={`${i}-${j}`} href={p.href} target="_blank" rel="noreferrer">{p.text}</a>,
          )
        ),
      )}
    </>
  );
}

function hostOf(url?: string) {
  try {
    return url ? new URL(url).hostname.replace(/^www\./, '') : '';
  } catch {
    return '';
  }
}

function Reactions({ msg }: { msg: Message }) {
  if (!msg.reactions.length) return null;
  const emojis = [...new Set(msg.reactions.map((r) => colorEmoji(r.emoji)))].slice(0, 3);
  const who = msg.reactions.map((r) => `${colorEmoji(r.emoji)} ${r.actor}`).join('\n');
  return (
    <span className="reactions" title={who}>
      {emojis.join('')}
      {msg.reactions.length > 1 && <span className="reactions-n">{msg.reactions.length}</span>}
    </span>
  );
}

/** Exports often store a heart as the plain "❤" character, which draws as a black text heart.
 *  Adding the emoji marker (U+FE0F) makes it the red emoji heart. */
const colorEmoji = (e: string) => e.replace(/\u2764(?!\uFE0F)/g, '\u2764\uFE0F');

const SOURCE_LABEL: Record<Message['source'], string> = {
  facebook: 'From the Facebook export',
  e2ee: 'From the encrypted Messenger export',
  instagram: 'From the Instagram export',
};

function MessageRowImpl({ msg, prev, next, mine, isGroup, highlight, speaking, origin, number, onSelect }: Props) {
  const [lightbox, setLightbox] = useState<number | null>(null);
  const openGallery = useContext(ChatGalleryContext);
  const showSeparator = !prev || needsSeparator(prev.time, msg.time);
  const first = showSeparator || !sameRun(prev, msg);
  const last = !sameRun(msg, next) || (!!next && needsSeparator(msg.time, next.time));
  const separator = showSeparator && <div className="chat-sep">{separatorWhen(msg.time)}</div>;
  const hover = (...parts: string[]) => [number && `#${number.toLocaleString()}`, ...parts].filter(Boolean).join(' · ');

  if (msg.kind === 'system') {
    return (
      <div className="row-wrap">
        {separator}
        <div className={`chat-system${highlight ? ' hl' : ''}`} title={hover(fullDateTime(msg.time))}>{msg.text}</div>
      </div>
    );
  }

  if (msg.kind === 'call') {
    const missed = /missed/i.test(msg.text ?? '');
    const video = /video/i.test(msg.text ?? '');
    return (
      <div className="row-wrap">
        {separator}
        <div className={`row ${mine ? 'mine' : 'theirs'}${highlight ? ' hl' : ''}${speaking ? ' speaking' : ''}`}>
          {!mine && <span className="row-avatar" />}
          <div className="call-pill" title={hover(fullDateTime(msg.time))}>
            <span className={`call-icon${missed ? ' missed' : ''}`}>{missed ? <PhoneMissed size={18} /> : video ? <Video size={18} /> : <Phone size={18} />}</span>
            <span>
              <strong>{msg.text ?? (video ? 'Video chat' : 'Audio call')}</strong>
              {msg.callInfo && <small>{msg.callInfo.replace(/^Duration:\s*/, '')}</small>}
            </span>
          </div>
        </div>
      </div>
    );
  }

  const images = msg.media.filter((m) => m.kind === 'image' || m.kind === 'gif');
  const stickers = msg.media.filter((m) => m.kind === 'sticker');
  const videos = msg.media.filter((m) => m.kind === 'video');
  const audios = msg.media.filter((m) => m.kind === 'audio');
  const files = msg.media.filter((m) => m.kind === 'file');
  const bigEmoji = msg.text && !msg.media.length && !msg.share && isOnlyEmoji(msg.text);
  const shape = `${first ? 'first' : ''} ${last ? 'last' : ''}`;
  const pick = onSelect
    ? (e: React.MouseEvent) => {
        if (e.target instanceof Element && e.target.closest('a, button, video, audio, input')) return;
        if (window.getSelection()?.toString()) return; // selecting text, not clicking
        onSelect(msg);
      }
    : undefined;

  return (
    <div className="row-wrap">
      {separator}
      {isGroup && !mine && first && <div className="row-sender">{msg.sender}</div>}
      <div className={`row ${mine ? 'mine' : 'theirs'}${highlight ? ' hl' : ''}${speaking ? ' speaking' : ''}`}>
        {!mine && <span className="row-avatar">{last && <Avatar name={msg.sender} size={28} />}</span>}
        <div className={`stack ${msg.reactions.length ? 'has-reactions' : ''}`} title={hover(fullDateTime(msg.time), origin ?? SOURCE_LABEL[msg.source])} onClick={pick}>
          {msg.kind === 'unsent' && <div className={`bubble unsent ${shape}`}>{mine ? 'You unsent a message' : `${msg.sender.split(' ')[0]} unsent a message`}</div>}

          {!!images.length && (
            <div className={`media-grid n${Math.min(images.length, 3)}`}>
              {images.map((m, i) => (
                <button key={m.url} className="media-cell" onClick={() => (openGallery ? openGallery(m.url) : setLightbox(i))}>
                  <img src={m.kind === 'gif' ? m.url : thumb(m.url, images.length === 1 ? 640 : 320)} loading="lazy" decoding="async" alt="" />
                </button>
              ))}
            </div>
          )}
          {stickers.map((m) => <img key={m.url} className="sticker" src={m.url} loading="lazy" alt="Sticker" />)}
          {videos.map((m) => (
            <span key={m.url} className="chat-video-wrap">
              <video className="chat-video" src={m.url} controls preload="metadata" />
              {openGallery && <button className="chat-video-open" onClick={() => openGallery(m.url)} title="Open in viewer"><Maximize2 size={14} /></button>}
            </span>
          ))}
          {audios.map((m) => (
            <div key={m.url} className={`bubble audio ${shape}`}>
              <audio src={m.url} controls preload="none" />
            </div>
          ))}
          {files.map((m) => (
            <a key={m.url} className={`bubble file ${shape}`} href={m.url} target="_blank" rel="noreferrer">
              <FileText size={20} /> {m.name}
            </a>
          ))}

          {msg.share && (
            msg.share.url ? (
              <a className={`share-card ${shape}`} href={msg.share.url} target="_blank" rel="noreferrer">
                {msg.share.title && <strong>{msg.share.title}</strong>}
                {msg.share.text && <span className="share-text">{msg.share.text}</span>}
                <small>{hostOf(msg.share.url) || msg.share.url}</small>
              </a>
            ) : (
              <div className={`share-card missing ${shape}`}>{msg.share.text}</div>
            )
          )}

          {msg.text && (bigEmoji ? <div className="big-emoji">{msg.text}</div> : <div className={`bubble text ${shape}`}><Text text={msg.text} /></div>)}
          {!msg.text && !msg.media.length && !msg.share && msg.kind !== 'unsent' && <div className={`bubble unsent ${shape}`}>Attachment not available</div>}
          <Reactions msg={msg} />
        </div>
      </div>
      {lightbox !== null && <Lightbox items={images.map((media) => ({ media, caption: `${msg.sender} · ${fullDateTime(msg.time)}` }))} index={lightbox} onIndex={setLightbox} onClose={() => setLightbox(null)} />}
    </div>
  );
}

export const MessageRow = memo(MessageRowImpl);
