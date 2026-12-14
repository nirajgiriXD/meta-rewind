import { useCallback, useEffect, useRef, useState } from 'react';
import { Virtuoso, type VirtuosoHandle } from 'react-virtuoso';
import { ArrowDown, CalendarSearch, Info, Search, X } from 'lucide-react';
import type { Message, MessagePage, ThreadSummary } from '../../server/types.ts';
import { get } from '../api.ts';
import { useIsMe } from '../owner.tsx';
import { Avatar, GroupAvatar } from '../components/Avatar.tsx';
import { Spinner } from '../components/Spinner.tsx';
import { fullDate, plural } from '../util.ts';
import { MessageRow, type Variant } from './MessageRow.tsx';

// Messages are fetched in chunks. Only the chunks near what is on screen stay in memory;
// chunks further than KEEP_CHUNKS away are dropped and fetched again if you scroll back.
// (The list itself only keeps the rows on screen in the page; react-virtuoso handles that.)
const CHUNK = 200;
const KEEP_CHUNKS = 2;

export interface ChatViewHandle {
  jumpTo: (index: number) => void;
}

interface Props {
  thread: ThreadSummary;
  variant: Variant;
  initialIndex?: number;
  onToggleInfo: () => void;
  onToggleSearch: () => void;
  register: (h: ChatViewHandle) => void;
}

export function ChatView({ thread, variant, initialIndex, onToggleInfo, onToggleSearch, register }: Props) {
  const isMe = useIsMe();
  const total = thread.messageCount;
  const [chunks, setChunks] = useState<Map<number, Message[]>>(new Map());
  const [ready, setReady] = useState(false);
  const [highlight, setHighlight] = useState<number | null>(initialIndex ?? null);
  const [dateOpen, setDateOpen] = useState(false);
  const pending = useRef(new Set<number>());
  const virtuoso = useRef<VirtuosoHandle>(null);
  const centerChunk = useRef(0);
  const visibleEnd = useRef(0);
  const [atBottom, setAtBottom] = useState(true);
  const startIndex = Math.max(0, Math.min(initialIndex ?? total - 1, total - 1));

  const load = useCallback(
    (chunk: number) => {
      if (chunk < 0 || chunk * CHUNK >= total || pending.current.has(chunk)) return Promise.resolve();
      pending.current.add(chunk);
      // Plain fetch, not the shared cache: chunks must be free to leave memory.
      return fetch(`/api/threads/${thread.id}/messages?start=${chunk * CHUNK}&limit=${CHUNK}`)
        .then((r) => r.json() as Promise<MessagePage>)
        .then((p) => {
          if (Math.abs(chunk - centerChunk.current) > KEEP_CHUNKS) {
            pending.current.delete(chunk); // arrived after the user had already moved far away
            return;
          }
          setChunks((prev) => new Map(prev).set(chunk, p.messages));
        })
        .catch(() => pending.current.delete(chunk));
    },
    [thread.id, total],
  );

  /** Drop chunks far from the one on screen. */
  const evict = useCallback((center: number) => {
    centerChunk.current = center;
    setChunks((prev) => {
      const far = [...prev.keys()].filter((c) => Math.abs(c - center) > KEEP_CHUNKS);
      if (!far.length) return prev;
      const next = new Map(prev);
      for (const c of far) {
        next.delete(c);
        pending.current.delete(c);
      }
      return next;
    });
  }, []);

  // Load the messages around the starting point before showing the list, so it opens in place.
  useEffect(() => {
    const c = Math.floor(startIndex / CHUNK);
    centerChunk.current = c;
    Promise.all([load(c), load(c - 1), load(c + 1)]).then(() => setReady(true));
  }, [load, startIndex]);

  const jumpTo = useCallback(
    (index: number) => {
      const c = Math.floor(index / CHUNK);
      evict(c);
      Promise.all([load(c), load(c - 1), load(c + 1)]).then(() => {
        virtuoso.current?.scrollToIndex({ index, align: 'center', behavior: 'auto' });
        setHighlight(index);
      });
    },
    [load, evict],
  );

  const scrollToLatest = useCallback(() => {
    const last = total - 1;
    const c = Math.floor(last / CHUNK);
    const near = last - visibleEnd.current < 60;
    if (!near) evict(c);
    Promise.all([load(c), load(c - 1)]).then(() =>
      virtuoso.current?.scrollToIndex({ index: last, align: 'end', behavior: near ? 'smooth' : 'auto' }),
    );
  }, [total, load, evict]);

  useEffect(() => {
    register({ jumpTo });
  }, [register, jumpTo]);

  useEffect(() => {
    if (highlight === null) return;
    const t = setTimeout(() => setHighlight(null), 2500);
    return () => clearTimeout(t);
  }, [highlight]);

  const at = (i: number) => chunks.get(Math.floor(i / CHUNK))?.[i % CHUNK];
  const others = thread.participants.filter((p) => !isMe(p));
  const sourceText =
    thread.sources.length > 1 ? 'Facebook + encrypted chats' : thread.sources[0] === 'e2ee' ? 'Encrypted chat' : thread.sources[0] === 'instagram' ? 'Instagram' : 'Facebook';

  return (
    <section className="chat">
      <header className="chat-head">
        {thread.photo ? <Avatar name={thread.title} src={thread.photo} size={40} /> : thread.isGroup ? <GroupAvatar names={others} size={40} /> : <Avatar name={thread.title} size={40} />}
        <div className="chat-head-text">
          <strong>{thread.title}</strong>
          <small>
            {thread.isGroup ? `${plural(thread.participants.length, 'member')} · ` : ''}
            {plural(total, 'message')} · {sourceText}
            {thread.firstTime ? ` · since ${fullDate(thread.firstTime)}` : ''}
          </small>
        </div>
        <div className="chat-head-actions">
          <span className="date-jump">
            <button title="Jump to a date" onClick={() => setDateOpen((v) => !v)}><CalendarSearch size={20} /></button>
            {dateOpen && (
              <span className="date-pop">
                <input
                  type="date"
                  autoFocus
                  min={thread.firstTime ? new Date(thread.firstTime).toISOString().slice(0, 10) : undefined}
                  max={thread.lastTime ? new Date(thread.lastTime).toISOString().slice(0, 10) : undefined}
                  onChange={async (e) => {
                    if (!e.target.value) return;
                    const t = new Date(`${e.target.value}T00:00:00`).getTime();
                    const { index } = await get<{ index: number }>(`/api/threads/${thread.id}/index-at?time=${t}`);
                    setDateOpen(false);
                    jumpTo(index);
                  }}
                />
                <button onClick={() => setDateOpen(false)}><X size={16} /></button>
              </span>
            )}
          </span>
          <button title="Search in conversation" onClick={onToggleSearch}><Search size={20} /></button>
          <button title="Chat info" onClick={onToggleInfo}><Info size={20} /></button>
        </div>
      </header>
      <div className={`chat-body chat-${variant}`}>
        {!total ? (
          <div className="chat-empty">
            <Avatar name={thread.title} src={thread.photo} size={72} />
            <strong>{thread.title}</strong>
            <p>This chat has no messages in your export.</p>
          </div>
        ) : !ready ? (
          <Spinner />
        ) : (
          <Virtuoso
            key={thread.id}
            ref={virtuoso}
            totalCount={total}
            initialTopMostItemIndex={{ index: startIndex, align: initialIndex !== undefined ? 'center' : 'end' }}
            increaseViewportBy={{ top: 1200, bottom: 600 }}
            atBottomThreshold={160}
            atBottomStateChange={setAtBottom}
            rangeChanged={({ startIndex: s, endIndex: e }) => {
              visibleEnd.current = e;
              const c = Math.floor(((s + e) / 2) / CHUNK);
              if (c !== centerChunk.current) evict(c);
              load(Math.floor(s / CHUNK));
              load(Math.floor(e / CHUNK));
              // Fetch the next chunk a little before reaching it, in either direction.
              if (s % CHUNK < 60) load(Math.floor(s / CHUNK) - 1);
              if (e % CHUNK > CHUNK - 60) load(Math.floor(e / CHUNK) + 1);
            }}
            computeItemKey={(i) => at(i)?.id ?? `p${i}`}
            itemContent={(i) => {
              const msg = at(i);
              if (!msg) return <div className="row-placeholder" />;
              return (
                <MessageRow
                  msg={msg}
                  prev={at(i - 1)}
                  next={at(i + 1)}
                  mine={isMe(msg.sender)}
                  isGroup={thread.isGroup}
                  highlight={highlight === i}
                  variant={variant}
                />
              );
            }}
            components={{
              Header: () => (
                <div className="chat-intro">
                  {thread.photo ? <Avatar name={thread.title} src={thread.photo} size={64} /> : thread.isGroup ? <GroupAvatar names={others} size={64} /> : <Avatar name={thread.title} size={64} />}
                  <strong>{thread.title}</strong>
                  <small>The start of your conversation{thread.firstTime ? ` · ${fullDate(thread.firstTime)}` : ''}</small>
                </div>
              ),
              Footer: () => <div style={{ height: 16 }} />,
            }}
          />
        )}
        {ready && !!total && !atBottom && (
          <button className="to-latest" onClick={scrollToLatest} title="Go to the latest message" aria-label="Go to the latest message">
            <ArrowDown size={20} />
          </button>
        )}
      </div>
      <footer className="chat-compose">
        <div className="compose-fake">This is a memory. You can read it, but not reply.</div>
      </footer>
    </section>
  );
}
