import { useEffect, useRef, useState } from 'react';
import { ChevronDown, ChevronUp, Search, SearchX, X } from 'lucide-react';
import type { SearchHit, ThreadSummary } from '../../server/types.ts';
import { get } from '../api.ts';
import { useIsMe } from '../owner.tsx';
import { Avatar } from '../components/Avatar.tsx';
import { fullDate, fullDateTime, plural } from '../util.ts';
import { byMonth } from './ChatInfo.tsx';
import { PanelHead, panelJump } from './PanelHead.tsx';

const STEP = 200; // results fetched at first, and added by each "Show more"

interface Found {
  q: string;
  from: string | null;
  total: number;
  hits: SearchHit[];
}

/** Find words in the open chat. Newest first; the arrows (or Enter) go from one result to the next. */
export function ChatSearch({ thread, onJump, onClose }: { thread: ThreadSummary; onJump: (i: number) => void; onClose: () => void }) {
  const isMe = useIsMe();
  const [q, setQ] = useState('');
  const [from, setFrom] = useState<string | null>(null); // only messages by this person
  const [limit, setLimit] = useState(STEP);
  const [res, setRes] = useState<Found | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [at, setAt] = useState<number | null>(null); // the result you are on
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const jump = panelJump(onJump, onClose);
  const needle = q.trim();
  const short = needle.length < 2;

  useEffect(() => {
    if (short) {
      setRes(null);
      setError(null);
      return;
    }
    let live = true;
    const url = `/api/search?thread=${thread.id}&q=${encodeURIComponent(needle)}&limit=${limit}${from ? `&from=${encodeURIComponent(from)}` : ''}`;
    const t = setTimeout(
      () =>
        get<{ total: number; hits: SearchHit[] }>(url).then(
          (r) => {
            if (!live) return;
            setRes({ q: needle, from, ...r });
            setError(null);
          },
          (e: Error) => live && setError(e.message),
        ),
      200,
    );
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [needle, short, from, limit, thread.id]);

  /** A new search starts from the top. */
  const change = (next: { q?: string; from?: string | null }) => {
    if (next.q !== undefined) setQ(next.q);
    if (next.from !== undefined) setFrom(next.from);
    setLimit(STEP);
    setAt(null);
    if (list.current) list.current.scrollTop = 0;
  };

  const hits = res?.hits ?? [];
  const waiting = !short && !error && (res?.q !== needle || res.from !== from);
  const go = (i: number) => {
    if (!hits[i] || waiting) return;
    setAt(i);
    list.current?.querySelector(`[data-hit="${i}"]`)?.scrollIntoView({ block: 'nearest' });
    jump(hits[i].index);
  };
  const next = () => go(at === null ? 0 : at + 1);
  const prev = () => at !== null && go(at - 1);

  let n = 0; // counts results through the month groups
  return (
    <aside className="chat-info panel" aria-label="Search in conversation">
      <PanelHead icon={<Search size={17} />} title="Search in conversation" sub={thread.title} onClose={onClose} />
      <div className="find-top">
        <div className="find-box">
          <Search size={17} aria-hidden />
          <input
            ref={input}
            autoFocus
            value={q}
            onChange={(e) => change({ q: e.target.value })}
            onKeyDown={(e) => {
              if (e.nativeEvent.isComposing) return;
              if (e.key === 'Enter') (e.shiftKey ? prev : next)();
              else if (e.key === 'ArrowDown') next();
              else if (e.key === 'ArrowUp') prev();
              else if (e.key === 'Escape') q ? change({ q: '' }) : onClose();
              else return;
              e.preventDefault();
            }}
            placeholder="Search messages"
            aria-label="Search messages"
          />
          {q && <button onClick={() => { change({ q: '' }); input.current?.focus(); }} title="Clear" aria-label="Clear"><X size={15} /></button>}
        </div>
        {thread.participants.length > 1 && (
          <select className="find-from" value={from ?? ''} onChange={(e) => change({ from: e.target.value || null })} aria-label="Messages from">
            <option value="">From anyone</option>
            {thread.participants.map((p) => <option key={p} value={p}>{isMe(p) ? 'From you' : `From ${p}`}</option>)}
          </select>
        )}
      </div>
      {!short && !error && (
        <div className="find-count">
          <span role="status">
            {waiting ? 'Searching…' : at !== null ? `${(at + 1).toLocaleString()} of ${res!.total.toLocaleString()}` : plural(res!.total, 'result')}
          </span>
          <button onClick={prev} disabled={!at || waiting} title="Newer result (Shift+Enter)" aria-label="Newer result"><ChevronUp size={18} /></button>
          <button onClick={next} disabled={waiting || (at ?? -1) + 1 >= hits.length} title="Older result (Enter)" aria-label="Older result"><ChevronDown size={18} /></button>
        </div>
      )}
      <div className="panel-scroll find-scroll" ref={list}>
        {error ? (
          <p className="panel-error">{error}</p>
        ) : short ? (
          <div className="panel-empty">
            <span><Search size={24} /></span>
            <strong>Find a message</strong>
            <p>Type at least 2 letters to look through {plural(thread.messageCount, 'message')}.</p>
          </div>
        ) : !waiting && !hits.length ? (
          <div className="panel-empty">
            <span><SearchX size={24} /></span>
            <strong>Nothing found</strong>
            <p>No messages {from ? `from ${isMe(from) ? 'you' : from} ` : ''}with “{needle}”. Try a shorter word or another spelling.</p>
            {from && <button onClick={() => change({ from: null })}>Search everyone’s messages</button>}
          </div>
        ) : (
          byMonth(hits, (h) => h.message.time).map((g, k) => (
            <section key={`${g.month}:${k}`} className={waiting ? 'find-old' : undefined}>
              <h5>{g.month}</h5>
              <ul>
                {g.items.map((h) => {
                  const i = n++;
                  return (
                    <li key={h.index}>
                      <button data-hit={i} className={at === i ? 'on' : ''} aria-current={at === i || undefined} onClick={() => go(i)}>
                        <Avatar name={h.message.sender} size={34} />
                        <span className="find-hit">
                          <span className="find-hit-top"><strong>{isMe(h.message.sender) ? 'You' : h.message.sender}</strong><small title={fullDateTime(h.message.time)}>{fullDate(h.message.time)}</small></span>
                          <Highlight text={matchedText(h.message, res!.q)} q={res!.q} />
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </section>
          ))
        )}
        {!short && !error && !waiting && res!.total > hits.length && (
          <button className="panel-more" onClick={() => setLimit((x) => x + STEP)}>Show more <span>{(res!.total - hits.length).toLocaleString()} left</span></button>
        )}
      </div>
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
