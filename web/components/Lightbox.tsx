import { useCallback, useEffect, useRef } from 'react';
import { ChevronLeft, ChevronRight, Download, MessageCircle, X } from 'lucide-react';
import type { MediaRef } from '../../server/types.ts';

export interface LightboxItem {
  media: MediaRef;
  caption?: string;
}

// Thumbnails shown on each side of the current item. Only these are drawn, so a gallery
// of thousands of photos stays light.
const STRIP_SPAN = 12;

interface Props {
  items: LightboxItem[];
  index: number;
  onIndex: (i: number) => void;
  onClose: () => void;
  /** When set, shows a button that takes you to the message the item came from. */
  onShowInChat?: (i: number) => void;
}

export function Lightbox({ items, index, onIndex, onClose, onShowInChat }: Props) {
  const item = items[index];
  const prev = useCallback(() => index > 0 && onIndex(index - 1), [index, onIndex]);
  const next = useCallback(() => index < items.length - 1 && onIndex(index + 1), [index, items.length, onIndex]);
  const activeThumb = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      if (e.key === 'ArrowLeft') prev();
      if (e.key === 'ArrowRight') next();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose, prev, next]);

  useEffect(() => {
    activeThumb.current?.scrollIntoView({ block: 'nearest', inline: 'center' });
  }, [index]);

  // Warm up the neighbours so stepping through feels instant.
  useEffect(() => {
    for (const n of [items[index - 1], items[index + 1]]) {
      if (n && n.media.kind !== 'video') new Image().src = n.media.url;
    }
  }, [items, index]);

  if (!item) return null;
  const from = Math.max(0, index - STRIP_SPAN);
  const to = Math.min(items.length, index + STRIP_SPAN + 1);

  return (
    <div className="lightbox" onClick={onClose}>
      <div className="lightbox-top" onClick={(e) => e.stopPropagation()}>
        <span>{items.length > 1 ? `${index + 1} / ${items.length}` : ''}</span>
        <span className="lightbox-actions">
          {onShowInChat && (
            <button className="lightbox-chat" onClick={() => onShowInChat(index)} title="Show this message in the chat">
              <MessageCircle size={18} /> Show in chat
            </button>
          )}
          <a href={item.media.url} download title="Download"><Download size={20} /></a>
          <button onClick={onClose} title="Close (Esc)"><X size={22} /></button>
        </span>
      </div>
      {index > 0 && <button className="lightbox-nav left" title="Previous (←)" onClick={(e) => { e.stopPropagation(); prev(); }}><ChevronLeft size={32} /></button>}
      <div className={`lightbox-stage${items.length > 1 ? ' with-strip' : ''}`} onClick={(e) => e.stopPropagation()}>
        {item.media.kind === 'video' ? (
          <video key={item.media.url} src={item.media.url} controls autoPlay />
        ) : (
          <img key={item.media.url} src={item.media.url} alt="" />
        )}
        {item.caption && <div className="lightbox-caption">{item.caption}</div>}
      </div>
      {index < items.length - 1 && <button className="lightbox-nav right" title="Next (→)" onClick={(e) => { e.stopPropagation(); next(); }}><ChevronRight size={32} /></button>}
      {items.length > 1 && (
        <div className="lightbox-strip" onClick={(e) => e.stopPropagation()}>
          {from > 0 && <span className="lightbox-strip-more">+{from}</span>}
          {items.slice(from, to).map((it, k) => {
            const i = from + k;
            return (
              <button key={`${it.media.url}:${i}`} ref={i === index ? activeThumb : undefined} className={i === index ? 'on' : ''} onClick={() => onIndex(i)} title={it.caption}>
                {it.media.kind === 'video' ? <video src={it.media.url} preload="metadata" muted /> : <img src={it.media.url} alt="" loading="lazy" decoding="async" />}
              </button>
            );
          })}
          {to < items.length && <span className="lightbox-strip-more">+{items.length - to}</span>}
        </div>
      )}
    </div>
  );
}
