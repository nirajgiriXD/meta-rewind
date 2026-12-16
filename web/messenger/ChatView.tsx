import { useCallback, useEffect, useRef, useState } from 'react';
import { Virtuoso, type VirtuosoHandle } from 'react-virtuoso';
import { Link } from 'react-router-dom';
import { ArrowDown, ArrowLeft, ArrowUp, CalendarSearch, Info, MessageCircleQuestionMark, Search, Sparkles, X } from 'lucide-react';
import type { Message, MessagePage, ThreadSummary } from '../../server/types.ts';
import { get } from '../api.ts';
import { useIsMe } from '../owner.tsx';
import { Avatar, GroupAvatar } from '../components/Avatar.tsx';
import { Spinner } from '../components/Spinner.tsx';
import { fullDate, plural } from '../util.ts';
import { ChatDownload } from './ChatDownload.tsx';
import { MessageRow, type Variant } from './MessageRow.tsx';

// Loading works like Messenger itself: a chat opens with only its newest PAGE messages, and
// older ones are fetched when you reach the top (newer ones when you reach the bottom after
// a jump). So the scrollbar only covers what is loaded. At most MAX_KEPT messages are kept;
// past that, the end you scrolled away from is dropped. The list also only puts the rows on
// screen into the page (react-virtuoso).
const PAGE = 60;
const MAX_KEPT = 300;
// react-virtuoso needs a large, positive firstItemIndex that goes down as items are added on top.
const BASE = 1_000_000;

export interface ChatViewHandle {
  jumpTo: (index: number) => void;
}

interface Props {
  thread: ThreadSummary;
  variant: Variant;
  initialIndex?: number;
  onToggleInfo: () => void;
  /** Where the back arrow goes. The arrow shows only on small screens. */
  backTo?: string;
  onToggleSearch: () => void;
  /** Opens the panel where you ask the AI about this chat. */
  onToggleAsk?: () => void;
  /** Called when you click a message (to link it in the address). Returns false when that took the link away. */
  onPick?: (msg: Message) => boolean;
  /** Opens the AI chat simulator for this chat. */
  onSimulate?: () => void;
  register: (h: ChatViewHandle) => void;
}

/** The loaded slice of the chat: messages first .. first + items.length - 1. */
interface Window {
  first: number;
  items: Message[];
  epoch: number; // changes when we jump somewhere new and start a fresh slice
  open: { index: number; align: 'start' | 'center' | 'end' }; // where the list opens, inside items
}

interface ListContext {
  thread: ThreadSummary;
  others: string[];
  hasOlder: boolean;
  hasNewer: boolean;
}

function ListHeader({ context }: { context?: ListContext }) {
  if (!context) return null;
  if (context.hasOlder) return <div className="chat-loading-more"><Spinner /></div>;
  const { thread, others } = context;
  return (
    <div className="chat-intro">
      {thread.photo ? <Avatar name={thread.title} src={thread.photo} size={64} /> : thread.isGroup ? <GroupAvatar names={others} size={64} /> : <Avatar name={thread.title} size={64} />}
      <strong>{thread.title}</strong>
      <small>The start of your conversation{thread.firstTime ? ` · ${fullDate(thread.firstTime)}` : ''}</small>
    </div>
  );
}

function ListFooter({ context }: { context?: ListContext }) {
  return context?.hasNewer ? <div className="chat-loading-more"><Spinner /></div> : <div style={{ height: 16 }} />;
}

const LIST_COMPONENTS = { Header: ListHeader, Footer: ListFooter };

async function fetchMessages(threadId: string, start: number, end: number): Promise<Message[]> {
  if (end <= start) return [];
  const r = await fetch(`/api/threads/${threadId}/messages?start=${start}&limit=${end - start}`);
  return ((await r.json()) as MessagePage).messages;
}

export function ChatView({ thread, variant, initialIndex, onToggleInfo, onToggleSearch, onToggleAsk, register, backTo, onSimulate, onPick }: Props) {
  const isMe = useIsMe();
  const total = thread.messageCount;
  const [win, setWin] = useState<Window | null>(null);
  const [highlight, setHighlight] = useState<number | null>(initialIndex ?? null);
  const [dateOpen, setDateOpen] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(() => setNotice(null), 5000);
    return () => clearTimeout(t);
  }, [notice]);
  const [atBottom, setAtBottom] = useState(true);
  const [atTop, setAtTop] = useState(false);
  const virtuoso = useRef<VirtuosoHandle>(null);
  const winRef = useRef<Window | null>(null);
  winRef.current = win;
  const busy = useRef({ older: false, newer: false });

  /** Start a fresh slice around one message (or at the newest message). */
  const openAt = useCallback(
    async (index: number, align: Window['open']['align']) => {
      const start = align === 'end' ? Math.max(0, total - PAGE) : align === 'start' ? index : Math.max(0, index - PAGE / 2);
      const end = align === 'end' ? total : Math.min(total, index + (align === 'start' ? PAGE : PAGE / 2));
      const items = await fetchMessages(thread.id, start, end);
      busy.current = { older: false, newer: false };
      setWin((w) => ({ first: start, items, epoch: (w?.epoch ?? 0) + 1, open: { index: Math.max(0, index - start), align } }));
    },
    [thread.id, total],
  );

  useEffect(() => {
    if (!total) return;
    if (initialIndex !== undefined) openAt(Math.min(Math.max(0, initialIndex), total - 1), 'center');
    else openAt(total - 1, 'end');
  }, [openAt, initialIndex, total]);

  const loadOlder = useCallback(async () => {
    const w = winRef.current;
    if (!w || w.first === 0 || busy.current.older) return;
    busy.current.older = true;
    const older = await fetchMessages(thread.id, Math.max(0, w.first - PAGE), w.first);
    setWin((cur) => {
      if (!cur || cur.epoch !== w.epoch || cur.first !== w.first) return cur;
      let items = [...older, ...cur.items];
      if (items.length > MAX_KEPT) items = items.slice(0, MAX_KEPT); // drop the far (newest) end
      return { ...cur, first: cur.first - older.length, items };
    });
    busy.current.older = false;
  }, [thread.id]);

  const loadNewer = useCallback(async () => {
    const w = winRef.current;
    if (!w || w.first + w.items.length >= total || busy.current.newer) return;
    busy.current.newer = true;
    const from = w.first + w.items.length;
    const newer = await fetchMessages(thread.id, from, Math.min(total, from + PAGE));
    setWin((cur) => {
      if (!cur || cur.epoch !== w.epoch || cur.first + cur.items.length !== from) return cur;
      let items = [...cur.items, ...newer];
      let first = cur.first;
      if (items.length > MAX_KEPT) {
        const drop = items.length - MAX_KEPT; // drop the far (oldest) end
        items = items.slice(drop);
        first += drop;
      }
      return { ...cur, first, items };
    });
    busy.current.newer = false;
  }, [thread.id, total]);

  const jumpTo = useCallback(
    (index: number) => {
      const w = winRef.current;
      setHighlight(index);
      if (w && index >= w.first && index < w.first + w.items.length) {
        virtuoso.current?.scrollToIndex({ index: index - w.first, align: 'center', behavior: 'auto' });
      } else {
        openAt(index, 'center');
      }
    },
    [openAt],
  );

  const scrollToLatest = useCallback(() => {
    const w = winRef.current;
    if (w && w.first + w.items.length >= total) {
      const far = w.items.length > 120;
      virtuoso.current?.scrollToIndex({ index: w.items.length - 1, align: 'end', behavior: far ? 'auto' : 'smooth' });
    } else {
      openAt(total - 1, 'end');
    }
  }, [total, openAt]);

  const scrollToFirst = useCallback(() => {
    const w = winRef.current;
    if (w && w.first === 0) {
      const far = w.items.length > 120;
      virtuoso.current?.scrollToIndex({ index: 0, align: 'start', behavior: far ? 'auto' : 'smooth' });
    } else {
      openAt(0, 'start');
    }
  }, [openAt]);

  /** A click on a message: hand it on, and mark it while it is the linked one. */
  const select = useCallback(
    (msg: Message) => {
      const linkedNow = onPick?.(msg) ?? false;
      const w = winRef.current;
      const i = w ? w.items.indexOf(msg) : -1;
      setHighlight(linkedNow && w && i >= 0 ? w.first + i : null);
    },
    [onPick],
  );

  useEffect(() => {
    register({ jumpTo });
  }, [register, jumpTo]);

  useEffect(() => {
    if (highlight === null) return;
    const t = setTimeout(() => setHighlight(null), 2500);
    return () => clearTimeout(t);
  }, [highlight]);

  const others = thread.participants.filter((p) => !isMe(p));
  const sourceText =
    thread.sources.length > 1 ? 'Facebook + encrypted chats' : thread.sources[0] === 'e2ee' ? 'Encrypted chat' : thread.sources[0] === 'instagram' ? 'Instagram' : 'Facebook';

  return (
    <section className="chat">
      <header className="chat-head">
        {backTo && <Link to={backTo} className="chat-back" title="All chats" aria-label="All chats"><ArrowLeft size={22} /></Link>}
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
          {!!total && <ChatDownload threadId={thread.id} messages={total} />}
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
                    const picked = new Date(`${e.target.value}T00:00:00`);
                    const { index, time: found } = await get<{ index: number; time: number | null }>(`/api/threads/${thread.id}/index-at?time=${picked.getTime()}`);
                    setDateOpen(false);
                    jumpTo(index);
                    // Say so when that day had no messages and we landed on another day.
                    const day = (t: number) => new Date(t).toDateString();
                    if (found && day(found) !== day(picked.getTime())) {
                      const when = found < picked.getTime() ? 'the last one before it' : 'the next one';
                      setNotice(`No messages on ${fullDate(picked.getTime())}. Showing ${when}, ${fullDate(found)}.`);
                    } else setNotice(null);
                  }}
                />
                <button onClick={() => setDateOpen(false)}><X size={16} /></button>
              </span>
            )}
          </span>
          {onSimulate && <button title="Chat with an AI copy of this chat" onClick={onSimulate}><Sparkles size={20} /></button>}
          {onToggleAsk && <button title="Ask the AI about this chat" onClick={onToggleAsk}><MessageCircleQuestionMark size={20} /></button>}
          <button title="Search in conversation" onClick={onToggleSearch}><Search size={20} /></button>
          <button title="Chat info" onClick={onToggleInfo}><Info size={20} /></button>
        </div>
      </header>
      <div className={`chat-body chat-${variant}`}>
        {notice && <div className="chat-notice" role="status" onClick={() => setNotice(null)}>{notice}</div>}
        {!total ? (
          <div className="chat-empty">
            <Avatar name={thread.title} src={thread.photo} size={72} />
            <strong>{thread.title}</strong>
            <p>This chat has no messages in your export.</p>
          </div>
        ) : !win ? (
          <Spinner />
        ) : (
          <Virtuoso
            key={`${thread.id}:${win.epoch}`}
            ref={virtuoso}
            data={win.items}
            firstItemIndex={BASE + win.first}
            initialTopMostItemIndex={{ index: win.open.index, align: win.open.align }}
            context={{ thread, others, hasOlder: win.first > 0, hasNewer: win.first + win.items.length < total }}
            components={LIST_COMPONENTS}
            increaseViewportBy={{ top: 600, bottom: 300 }}
            startReached={loadOlder}
            endReached={loadNewer}
            atBottomThreshold={160}
            atBottomStateChange={setAtBottom}
            atTopThreshold={160}
            atTopStateChange={setAtTop}
            computeItemKey={(_, msg) => msg.id}
            itemContent={(i, msg) => {
              const rel = i - BASE - win.first;
              return (
                <MessageRow
                  msg={msg}
                  prev={win.items[rel - 1]}
                  next={win.items[rel + 1]}
                  mine={isMe(msg.sender)}
                  isGroup={thread.isGroup}
                  highlight={highlight === i - BASE}
                  variant={variant}
                  onSelect={onPick && select}
                />
              );
            }}
          />
        )}
        {win && !!total && (
          <div className="chat-jumps">
            {(!atTop || win.first > 0) && (
              <button className="to-latest" onClick={scrollToFirst} title="Go to the first message" aria-label="Go to the first message">
                <ArrowUp size={20} />
              </button>
            )}
            {(!atBottom || win.first + win.items.length < total) && (
              <button className="to-latest" onClick={scrollToLatest} title="Go to the latest message" aria-label="Go to the latest message">
                <ArrowDown size={20} />
              </button>
            )}
          </div>
        )}
      </div>
      <footer className="chat-compose">
        <div className="compose-fake">
          This is a memory. You can read it, but not reply.
        </div>
      </footer>
    </section>
  );
}
