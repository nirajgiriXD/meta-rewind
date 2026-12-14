import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';
import type { Album } from '../../server/types.ts';
import { useApi } from '../api.ts';
import { Lightbox } from '../components/Lightbox.tsx';
import { Empty, Spinner } from '../components/Spinner.tsx';
import { fullDateTime, plural } from '../util.ts';

export default function Photos() {
  const { albumId } = useParams();
  const { data: albums } = useApi<Album[]>('/api/facebook/albums');
  const [box, setBox] = useState<number | null>(null);
  if (!albums) return <Spinner />;
  const album = albums.find((a) => a.id === albumId);

  if (album) {
    return (
      <div className="fb-card">
        <div className="fb-card-head">
          <h2><Link to="/facebook/photos" className="fb-back"><ArrowLeft size={20} /></Link> {album.name}</h2>
          <span className="muted">{plural(album.count, 'photo')}</span>
        </div>
        <div className="fb-photo-grid">
          {album.photos.map((p, i) => (
            <button key={p.media.url} onClick={() => setBox(i)} title={p.time ? fullDateTime(p.time) : ''}>
              {p.media.kind === 'video' ? <video src={p.media.url} preload="metadata" /> : <img src={p.media.url} loading="lazy" alt="" />}
            </button>
          ))}
        </div>
        {box !== null && (
          <Lightbox
            items={album.photos.map((p) => ({ media: p.media, caption: [p.description, p.time && fullDateTime(p.time), ...p.fields.filter((f) => /taken|camera model/i.test(f.label)).map((f) => `${f.label}: ${f.value}`)].filter(Boolean).join(' · ') }))}
            index={box}
            onIndex={setBox}
            onClose={() => setBox(null)}
          />
        )}
      </div>
    );
  }

  const all = albums.flatMap((a) => a.photos);
  return (
    <>
      <div className="fb-card">
        <div className="fb-card-head"><h2>Albums</h2></div>
        {!albums.length && <Empty title="No albums in this export" />}
        <div className="fb-album-grid">
          {albums.map((a) => (
            <Link key={a.id} to={`/facebook/photos/${a.id}`} className="fb-album">
              <span className="fb-album-cover">{a.cover && <img src={a.cover} loading="lazy" alt="" />}</span>
              <strong>{a.name}</strong>
              <small className="muted">{plural(a.count, 'item')}</small>
            </Link>
          ))}
        </div>
      </div>
      {!!all.length && (
        <div className="fb-card">
          <div className="fb-card-head"><h2>Your photos</h2></div>
          <div className="fb-photo-grid">
            {all.map((p, i) => (
              <button key={p.media.url + i} onClick={() => setBox(i)}>
                <img src={p.media.url} loading="lazy" alt="" />
              </button>
            ))}
          </div>
          {box !== null && <Lightbox items={all.map((p) => ({ media: p.media, caption: p.time ? fullDateTime(p.time) : undefined }))} index={box} onIndex={setBox} onClose={() => setBox(null)} />}
        </div>
      )}
    </>
  );
}
