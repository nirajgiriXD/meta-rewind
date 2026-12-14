import { useCallback, useEffect } from 'react';
import { ChevronLeft, ChevronRight, Download, X } from 'lucide-react';
import type { MediaRef } from '../../server/types.ts';

export interface LightboxItem {
  media: MediaRef;
  caption?: string;
}

export function Lightbox({ items, index, onIndex, onClose }: { items: LightboxItem[]; index: number; onIndex: (i: number) => void; onClose: () => void }) {
  const item = items[index];
  const prev = useCallback(() => index > 0 && onIndex(index - 1), [index, onIndex]);
  const next = useCallback(() => index < items.length - 1 && onIndex(index + 1), [index, items.length, onIndex]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      if (e.key === 'ArrowLeft') prev();
      if (e.key === 'ArrowRight') next();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose, prev, next]);
  if (!item) return null;
  return (
    <div className="lightbox" onClick={onClose}>
      <div className="lightbox-top" onClick={(e) => e.stopPropagation()}>
        <span>{items.length > 1 ? `${index + 1} / ${items.length}` : ''}</span>
        <span className="lightbox-actions">
          <a href={item.media.url} download title="Download"><Download size={20} /></a>
          <button onClick={onClose} title="Close (Esc)"><X size={22} /></button>
        </span>
      </div>
      {index > 0 && <button className="lightbox-nav left" onClick={(e) => { e.stopPropagation(); prev(); }}><ChevronLeft size={32} /></button>}
      <div className="lightbox-stage" onClick={(e) => e.stopPropagation()}>
        {item.media.kind === 'video' ? (
          <video key={item.media.url} src={item.media.url} controls autoPlay />
        ) : (
          <img key={item.media.url} src={item.media.url} alt="" />
        )}
        {item.caption && <div className="lightbox-caption">{item.caption}</div>}
      </div>
      {index < items.length - 1 && <button className="lightbox-nav right" onClick={(e) => { e.stopPropagation(); next(); }}><ChevronRight size={32} /></button>}
    </div>
  );
}
