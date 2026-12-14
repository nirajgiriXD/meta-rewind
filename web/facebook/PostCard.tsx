import { useState } from 'react';
import { Globe, MapPin } from 'lucide-react';
import type { Post } from '../../server/types.ts';
import { Avatar } from '../components/Avatar.tsx';
import { Lightbox } from '../components/Lightbox.tsx';
import { fullDateTime, linkify } from '../util.ts';
import { MediaThumb } from '../components/MediaThumb.tsx';

export function PostCard({ post, name, avatar }: { post: Post; name: string; avatar?: string }) {
  const [box, setBox] = useState<number | null>(null);
  const shown = post.media.slice(0, 5);
  const extra = post.media.length - shown.length;
  const headline = post.title && post.title !== name ? post.title.replace(name, '').trim() : '';
  return (
    <article className="fb-card fb-post">
      <header className="fb-post-head">
        <Avatar name={name} src={avatar} size={40} />
        <div>
          <strong>{name}</strong> {headline && <span className="muted">{headline}</span>}
          <small className="muted">
            {post.time ? fullDateTime(post.time) : ''} · <Globe size={12} />
          </small>
        </div>
      </header>
      {post.text && (
        <p className="fb-post-text">
          {linkify(post.text).map((p, i) => (typeof p === 'string' ? p : <a key={i} href={p.href} target="_blank" rel="noreferrer">{p.href}</a>))}
        </p>
      )}
      {post.place && <p className="fb-post-place"><MapPin size={14} /> {post.place}</p>}
      {!!shown.length && (
        <div className={`fb-post-media n${shown.length}`}>
          {shown.map((m, i) => (
            <button key={m.url} onClick={() => setBox(i)}>
              <MediaThumb media={m} size={shown.length === 1 ? 640 : 320} />
              {i === shown.length - 1 && extra > 0 && <span className="fb-more">+{extra}</span>}
            </button>
          ))}
        </div>
      )}
      {!!post.fields.length && (
        <dl className="fb-post-fields">
          {post.fields.map((f, i) => (
            <div key={i}><dt>{f.label}</dt><dd>{f.href ? <a href={f.href} target="_blank" rel="noreferrer">{f.value}</a> : f.value}</dd></div>
          ))}
        </dl>
      )}
      {box !== null && <Lightbox items={post.media.map((media) => ({ media, caption: post.text }))} index={box} onIndex={setBox} onClose={() => setBox(null)} />}
    </article>
  );
}
