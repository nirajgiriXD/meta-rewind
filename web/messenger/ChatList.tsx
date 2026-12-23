import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Virtuoso } from 'react-virtuoso';
import { Lock, Search } from 'lucide-react';
import type { ChatApp, ThreadFilter, ThreadPage, ThreadSummary } from '../../server/types.ts';
import { ask } from '../api.ts';
import { useIsMe } from '../owner.tsx';
import { Avatar, GroupAvatar } from '../components/Avatar.tsx';
import { Spinner } from '../components/Spinner.tsx';
import { shortWhen } from '../util.ts';

// Chats are fetched PAGE at a time, and the next page only when you scroll near the end.
// Like the messages, only the rows on screen are kept in the page.
const PAGE = 30;

const FILTERS: { key: ThreadFilter; label: string; count?: keyof ThreadPage['counts'] }[] = [
  { key: 'inbox', label: 'Inbox' },
  { key: 'groups', label: 'Groups', count: 'groups' },
  { key: 'archived', label: 'Archived', count: 'archived' },
  { key: 'requests', label: 'Requests', count: 'requests' },
];

export function ChatList({ app, activeId, base, title }: { app: ChatApp; activeId?: string; base: string; title: React.ReactNode }) {
  const isMe = useIsMe();
  const [q, setQ] = useState('');
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<ThreadFilter>('inbox');
  const [items, setItems] = useState<ThreadSummary[]>([]);
  const [total, setTotal] = useState<number | null>(null);
  const [counts, setCounts] = useState<ThreadPage['counts'] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const loading = useRef(false);
  const generation = useRef(0); // bumps when search or filter changes, so stale pages are ignored

  useEffect(() => {
    const t = setTimeout(() => setQuery(q.trim()), 200);
    return () => clearTimeout(t);
  }, [q]);

  const fetchPage = useCallback(
    (offset: number) => {
      const gen = generation.current;
      loading.current = true;
      const params = new URLSearchParams({ app, filter, offset: String(offset), limit: String(PAGE) });
      if (query) params.set('q', query);
      setError(null);
      ask(`/api/threads?${params}`)
        .then(async (r) => (r.ok ? (r.json() as Promise<ThreadPage>) : Promise.reject(new Error((await r.json().catch(() => null))?.error ?? r.statusText))))
        .then((page) => {
          if (gen !== generation.current) return;
          setItems((prev) => (offset === 0 ? page.threads : [...prev, ...page.threads]));
          setTotal(page.total);
          setCounts(page.counts);
        })
        .catch((e: Error) => {
          if (gen === generation.current) setError(e.message);
        })
        .finally(() => {
          if (gen === generation.current) loading.current = false;
        });
    },
    [app, filter, query],
  );

  // New search or filter: start again from the first page.
  useEffect(() => {
    generation.current++;
    setItems([]);
    setTotal(null);
    fetchPage(0);
  }, [fetchPage]);

  const loadMore = useCallback(() => {
    if (loading.current || total === null || items.length >= total) return;
    fetchPage(items.length);
  }, [fetchPage, items.length, total]);

  const problem = error && (
    <div className="chat-lost" role="alert">
      <p>{error}</p>
      <button onClick={() => fetchPage(items.length)}>Try again</button>
    </div>
  );

  return (
    <aside className="chat-list">
      <div className="chat-list-head">
        <h1>{title}</h1>
        <label className="chat-search">
          <Search size={16} />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search chats" />
        </label>
        <div className="chip-row">
          {FILTERS.filter((f) => !f.count || (counts?.[f.count] ?? 0) > 0).map((f) => (
            <button key={f.key} className={filter === f.key ? 'on' : ''} onClick={() => setFilter(f.key)}>{f.label}</button>
          ))}
        </div>
      </div>
      <div className="chat-list-items">
        {total === null ? (
          problem || <Spinner />
        ) : !items.length ? (
          <p className="chat-list-none">No chats found.</p>
        ) : (
          <Virtuoso
            data={items}
            endReached={loadMore}
            increaseViewportBy={400}
            computeItemKey={(_, t) => t.id}
            itemContent={(_, t) => {
              const others = t.participants.filter((p) => !isMe(p));
              const who = t.lastSender && isMe(t.lastSender) ? 'You: ' : t.isGroup && t.lastSender ? `${t.lastSender.split(' ')[0]}: ` : '';
              return (
                <Link to={`${base}/${t.id}`} className={`chat-item${t.id === activeId ? ' active' : ''}`}>
                  {t.photo ? <Avatar name={t.title} src={t.photo} size={52} /> : t.isGroup ? <GroupAvatar names={others} size={52} /> : <Avatar name={t.title} size={52} />}
                  <span className="chat-item-text">
                    <strong>{t.title}</strong>
                    <small>
                      <span className="chat-item-snippet">{t.messageCount ? `${who}${t.lastSnippet ?? ''}` : 'No messages'}</span>
                      {t.lastTime ? <span> · {shortWhen(t.lastTime)}</span> : null}
                    </small>
                  </span>
                  {t.sources.includes('e2ee') && <Lock size={12} className="chat-item-lock" aria-label="Has encrypted messages" />}
                </Link>
              );
            }}
            components={{
              Footer: () => (total !== null && items.length < total ? <div className="chat-list-more">{problem || <Spinner />}</div> : <div style={{ height: 72 }} />),
            }}
          />
        )}
      </div>
    </aside>
  );
}
