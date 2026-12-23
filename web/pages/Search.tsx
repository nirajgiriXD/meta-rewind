import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Search as SearchIcon } from 'lucide-react';
import type { ArchiveHit, SearchHit } from '../../server/types.ts';
import { get } from '../api.ts';
import { Avatar } from '../components/Avatar.tsx';
import { Empty, Spinner } from '../components/Spinner.tsx';
import { FacebookMark, InstagramMark, MessengerMark } from '../components/Marks.tsx';
import { MediaThumb } from '../components/MediaThumb.tsx';
import { Highlight, matchedText } from '../messenger/ChatSearch.tsx';
import { fullDate, fullDateTime, plural } from '../util.ts';

type Scope = 'all' | 'messenger' | 'instagram' | 'posts' | 'people';
const SCOPES: { id: Scope; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'messenger', label: 'Messenger' },
  { id: 'instagram', label: 'Instagram chats' },
  { id: 'posts', label: 'Posts & photos' },
  { id: 'people', label: 'People' },
];
// How many posts and people show above the messages under "All".
const PREVIEW = 6;
import '../styles/pages.css';

export default function SearchPage() {
  const [params, setParams] = useSearchParams();
  const q = params.get('q') ?? '';
  const [input, setInput] = useState(q);
  const [res, setRes] = useState<{ total: number; hits: SearchHit[] } | null>(null);
  const [archive, setArchive] = useState<ArchiveHit[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const scope = (SCOPES.find((s) => s.id === params.get('in'))?.id ?? 'all') as Scope;
  const setScope = (s: Scope) => setParams({ ...(q ? { q } : {}), ...(s !== 'all' ? { in: s } : {}) }, { replace: true });
  const wantsMessages = scope === 'all' || scope === 'messenger' || scope === 'instagram';
  const wantsArchive = scope === 'all' || scope === 'posts' || scope === 'people';

  useEffect(() => setInput(q), [q]);
  useEffect(() => {
    if (!q.trim()) {
      setRes(null);
      setArchive(null);
      setError(null);
      return;
    }
    let live = true;
    setBusy(true);
    setError(null);
    const app = scope === 'messenger' || scope === 'instagram' ? `&app=${scope}` : '';
    Promise.all([
      wantsMessages ? get<{ total: number; hits: SearchHit[] }>(`/api/search?q=${encodeURIComponent(q)}&limit=500${app}`) : null,
      wantsArchive ? get<ArchiveHit[]>(`/api/search/archive?q=${encodeURIComponent(q)}`) : null,
    ])
      .then(([m, a]) => {
        if (!live) return;
        setRes(m);
        setArchive(a);
      })
      .catch((e: Error) => {
        if (!live) return;
        setRes(null);
        setArchive(null);
        setError(e.message);
      })
      .finally(() => live && setBusy(false));
    return () => {
      live = false;
    };
  }, [q, scope, wantsMessages, wantsArchive]);

  const posts = (archive ?? []).filter((h) => h.group === 'posts' && scope !== 'people');
  const people = (archive ?? []).filter((h) => h.group === 'people' && scope !== 'posts');
  const nothing = !busy && !error && !!q.trim() && !(res?.hits.length || posts.length || people.length);

  return (
    <div className="page">
      <header className="page-hero">
        <h1><SearchIcon size={26} /> Search everything</h1>
        <form onSubmit={(e) => { e.preventDefault(); setParams({ ...(input.trim() ? { q: input.trim() } : {}), ...(scope !== 'all' ? { in: scope } : {}) }); }} className="big-search">
          <input autoFocus value={input} onChange={(e) => setInput(e.target.value)} placeholder="Words, names, links…" />
          <button type="submit">Search</button>
        </form>
        <div className="chip-row center">
          {SCOPES.map((s) => (
            <button key={s.id} className={scope === s.id ? 'on' : ''} onClick={() => setScope(s.id)}>{s.label}</button>
          ))}
        </div>
      </header>
      {busy && <Spinner />}
      {!busy && error && <Empty title="Could not search">{error}</Empty>}
      {!busy && !!posts.length && (
        <ArchiveSection title="Posts & photos" hits={posts} q={q} more={scope === 'all' ? () => setScope('posts') : undefined} />
      )}
      {!busy && !!people.length && (
        <ArchiveSection title="People" hits={people} q={q} more={scope === 'all' ? () => setScope('people') : undefined} />
      )}
      {nothing && <Empty title="No matches">Try fewer or different words.</Empty>}
      {!busy && res && !!res.hits.length && (
        <>
          {scope === 'all' && (!!posts.length || !!people.length) && <h2 className="sr-heading">Messages</h2>}
          <p className="muted center">{plural(res.total, 'message')} found{res.total > res.hits.length ? ` · showing the newest ${res.hits.length}` : ''}</p>
          <ul className="search-results">
            {res.hits.map((h) => (
              <li key={h.message.id}>
                <Link to={`${h.app === 'instagram' ? '/instagram/direct' : '/messenger'}/${h.threadId}?at=${h.index}`}>
                  <Avatar name={h.message.sender} size={40} />
                  <span>
                    <span className="sr-top">
                      <strong>{h.message.sender}</strong>
                      <span className="muted">in {h.threadTitle}</span>
                      {h.app === 'instagram' ? <InstagramMark size={14} /> : <MessengerMark size={14} />}
                      <small className="muted">{fullDateTime(h.message.time)}</small>
                    </span>
                    <Highlight text={matchedText(h.message, q)} q={q} />
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}

function ArchiveSection({ title, hits, q, more }: { title: string; hits: ArchiveHit[]; q: string; more?: () => void }) {
  const shown = more ? hits.slice(0, PREVIEW) : hits;
  return (
    <section className="sr-section">
      <h2 className="sr-heading">
        {title} <span className="muted">· {hits.length.toLocaleString()}</span>
        {more && hits.length > shown.length && <button onClick={more}>See all</button>}
      </h2>
      <ul className="search-results">
        {shown.map((h, i) => (
          <li key={`${h.kind}:${h.link}:${i}`}>
            <Link to={h.link}>
              {h.media ? <span className="sr-thumb"><MediaThumb media={h.media} size={160} /></span> : <Avatar name={h.title} size={40} />}
              <span>
                <span className="sr-top">
                  <strong><Highlight text={h.title} q={q} /></strong>
                  {h.kind.startsWith('ig') || h.kind === 'follower' || h.kind === 'following' ? <InstagramMark size={14} /> : <FacebookMark size={14} />}
                  {h.time && <small className="muted">{h.group === 'people' ? `since ${fullDate(h.time)}` : fullDateTime(h.time)}</small>}
                </span>
                {h.text && <Highlight text={h.text.length > 240 ? `${h.text.slice(0, 240)}…` : h.text} q={q} />}
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
