import { useEffect, useState } from 'react';
import { FileText, Lock, X } from 'lucide-react';
import type { MediaRef, SearchHit, ThreadSummary } from '../../server/types.ts';
import { get, useApi } from '../api.ts';
import { useIsMe } from '../owner.tsx';
import { Avatar, GroupAvatar } from '../components/Avatar.tsx';
import { Lightbox } from '../components/Lightbox.tsx';
import { fullDate, fullDateTime, plural, shortWhen } from '../util.ts';

type MediaItem = { index: number; time: number; sender: string; media: MediaRef };

export function ChatInfo({ thread, onJump, onClose }: { thread: ThreadSummary; onJump: (i: number) => void; onClose: () => void }) {
  const isMe = useIsMe();
  const { data: media } = useApi<MediaItem[]>(`/api/threads/${thread.id}/media`);
  const [tab, setTab] = useState<'media' | 'files'>('media');
  const [lightbox, setLightbox] = useState<number | null>(null);
  const others = thread.participants.filter((p) => !isMe(p));
  const pics = (media ?? []).filter((m) => m.media.kind === 'image' || m.media.kind === 'video' || m.media.kind === 'gif');
  const files = (media ?? []).filter((m) => m.media.kind === 'file' || m.media.kind === 'audio');

  return (
    <aside className="chat-info">
      <button className="panel-close" onClick={onClose} title="Close"><X size={18} /></button>
      <div className="chat-info-top">
        {thread.photo ? <Avatar name={thread.title} src={thread.photo} size={80} /> : thread.isGroup ? <GroupAvatar names={others} size={80} /> : <Avatar name={thread.title} size={80} />}
        <strong>{thread.title}</strong>
        <small>{plural(thread.messageCount, 'message')}</small>
        {thread.firstTime && thread.lastTime && <small>{fullDate(thread.firstTime)} – {fullDate(thread.lastTime)}</small>}
        {thread.sources.includes('e2ee') && <span className="e2ee-badge"><Lock size={12} /> Includes end-to-end encrypted messages</span>}
      </div>

      {thread.isGroup && (
        <details className="info-section" open={others.length <= 8}>
          <summary>Chat members ({thread.participants.length})</summary>
          <ul className="member-list">
            {thread.participants.map((p) => (
              <li key={p}><Avatar name={p} size={32} /> {p}{isMe(p) ? ' (you)' : ''}</li>
            ))}
          </ul>
        </details>
      )}

      <div className="info-section">
        <div className="seg">
          <button className={tab === 'media' ? 'on' : ''} onClick={() => setTab('media')}>Media ({pics.length})</button>
          <button className={tab === 'files' ? 'on' : ''} onClick={() => setTab('files')}>Files & voice ({files.length})</button>
        </div>
        {tab === 'media' ? (
          <div className="info-media">
            {pics.slice(0, 300).map((m, i) => (
              <button key={m.media.url + i} onClick={() => setLightbox(i)} title={fullDateTime(m.time)}>
                {m.media.kind === 'video' ? <video src={m.media.url} preload="metadata" muted /> : <img src={m.media.url} loading="lazy" alt="" />}
              </button>
            ))}
            {!pics.length && <p className="muted">No photos or videos.</p>}
          </div>
        ) : (
          <ul className="info-files">
            {files.map((m, i) => (
              <li key={m.media.url + i}>
                {m.media.kind === 'audio' ? <audio src={m.media.url} controls preload="none" /> : <a href={m.media.url} target="_blank" rel="noreferrer"><FileText size={16} /> {m.media.name}</a>}
                <button className="link-btn" onClick={() => onJump(m.index)}>{m.sender.split(' ')[0]} · {shortWhen(m.time)}</button>
              </li>
            ))}
            {!files.length && <p className="muted">No files or voice messages.</p>}
          </ul>
        )}
      </div>
      {lightbox !== null && (
        <Lightbox
          items={pics.map((m) => ({ media: m.media, caption: `${m.sender} · ${fullDateTime(m.time)}` }))}
          index={lightbox}
          onIndex={setLightbox}
          onClose={() => setLightbox(null)}
        />
      )}
      {lightbox !== null && pics[lightbox] && (
        <button className="lightbox-jump" onClick={() => { onJump(pics[lightbox].index); setLightbox(null); }}>Show in chat</button>
      )}
    </aside>
  );
}

export function ChatSearch({ thread, onJump, onClose }: { thread: ThreadSummary; onJump: (i: number) => void; onClose: () => void }) {
  const [q, setQ] = useState('');
  const [res, setRes] = useState<{ total: number; hits: SearchHit[] } | null>(null);
  useEffect(() => {
    if (q.trim().length < 2) return setRes(null);
    const t = setTimeout(() => get<{ total: number; hits: SearchHit[] }>(`/api/search?thread=${thread.id}&q=${encodeURIComponent(q.trim())}&limit=300`).then(setRes), 200);
    return () => clearTimeout(t);
  }, [q, thread.id]);
  return (
    <aside className="chat-info">
      <button className="panel-close" onClick={onClose} title="Close"><X size={18} /></button>
      <h2 className="panel-title">Search in conversation</h2>
      <input className="panel-input" autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search…" />
      {res && <p className="muted">{plural(res.total, 'result')}</p>}
      <ul className="search-hits">
        {res?.hits.map((h) => (
          <li key={h.message.id}>
            <button onClick={() => onJump(h.index)}>
              <Avatar name={h.message.sender} size={32} />
              <span>
                <strong>{h.message.sender}</strong> <small>{fullDate(h.message.time)}</small>
                <Highlight text={matchedText(h.message, q)} q={q} />
              </span>
            </button>
          </li>
        ))}
      </ul>
    </aside>
  );
}

/** The part of a message that matched a search: its text, or the shared post's title, caption or link. */
export function matchedText(m: SearchHit['message'], q: string): string {
  const n = q.toLowerCase().trim();
  const parts = [m.text, m.share?.title, m.share?.text, m.share?.url].filter(Boolean) as string[];
  return parts.find((p) => p.toLowerCase().includes(n)) ?? parts[0] ?? '';
}

export function Highlight({ text, q }: { text: string; q: string }) {
  const i = text.toLowerCase().indexOf(q.toLowerCase().trim());
  if (i < 0 || !q.trim()) return <span className="hit-text">{text.slice(0, 140)}</span>;
  const start = Math.max(0, i - 50);
  return (
    <span className="hit-text">
      {start > 0 && '…'}
      {text.slice(start, i)}
      <mark>{text.slice(i, i + q.trim().length)}</mark>
      {text.slice(i + q.trim().length, i + 120)}
    </span>
  );
}
