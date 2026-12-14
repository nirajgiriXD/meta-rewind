import { useState } from 'react';
import { Play } from 'lucide-react';
import type { MediaRef } from '../../server/types.ts';
import { thumb, type ThumbSize } from '../util.ts';

/** A small preview of a photo or video. Videos show a still frame and a play badge. */
export function MediaThumb({ media, size = 320, lazy = true }: { media: MediaRef; size?: ThumbSize; lazy?: boolean }) {
  const [failed, setFailed] = useState(false);
  const video = media.kind === 'video';
  return (
    <span className={`media-thumb${video ? ' is-video' : ''}`}>
      {!failed ? (
        <img src={thumb(media.url, size)} loading={lazy ? 'lazy' : undefined} decoding="async" alt="" onError={() => setFailed(true)} />
      ) : video ? (
        <span className="media-thumb-blank" />
      ) : (
        <img src={media.url} loading={lazy ? 'lazy' : undefined} alt="" />
      )}
      {video && <span className="media-thumb-play"><Play size={16} fill="currentColor" /></span>}
    </span>
  );
}
