import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { ArrowDown, ArrowLeft, ArrowUp, Headphones, Info, MessageCircleQuestionMark, Search, Sparkles } from 'lucide-react';
import type { Message, MessagePage, ThreadSummary } from '../../server/types.ts';
import { messageKey } from '../../server/message-key.ts';
import { ask, get } from '../api.ts';
import { useIsMe } from '../owner.tsx';
import { Avatar, GroupAvatar } from '../components/Avatar.tsx';
import { Spinner } from '../components/Spinner.tsx';
import { fullDate, plural } from '../util.ts';
import { ChatDownload } from './ChatDownload.tsx';
import { DateJump } from './DateJump.tsx';
import { MessageRow, type Variant } from './MessageRow.tsx';

// Loading works like Messenger itself: a chat opens with only its newest PAGE messages, and
// older ones are fetched as you get near the top (newer ones near the bottom after a jump).
// So the scrollbar only covers what is loaded. At most MAX_KEPT messages are kept; past that,
// the end you scrolled away from is dropped.
//
// Every loaded message is in the page. A list that draws only the rows on screen has to guess
// the height of the rows above, and the chat jumps each time a guess is corrected. With real
// rows the browser itself keeps what you are reading in place (CSS scroll anchoring).
const PAGE = 60;
const MAX_KEPT = 300;
/** How close to an end, in pixels, the next messages are fetched: early enough to arrive unseen. */
const LOAD_AHEAD = 1500;
/** This close to an end counts as being there, for the jump buttons. */
const END_THRESHOLD = 160;
const ANCHORS = typeof CSS !== 'undefined' && CSS.supports('overflow-anchor', 'auto');

type Align = 'start' | 'center' | 'end';

export interface ChatViewHandle {
  jumpTo: (index: number) => void;
  /** Scrolls to a message without flashing it. */
  reveal: (index: number) => void;
  /** The first message on screen, if any. */
  currentIndex: () => number | null;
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
  /** Opens "Listen to this chat". */
  onListen?: () => void;
  /** The message being read out loud, marked in the list. */
  speaking?: number | null;
  /** Shown in place of the message box, such as the listening controls. */
  footer?: ReactNode;
  register: (h: ChatViewHandle) => void;
}

/** The loaded slice of the chat: messages first .. first + items.length - 1. */
interface Window {
  first: number;
  items: Message[];
  epoch: number; // changes when we jump somewhere new and start a fresh slice
}

function ListHeader({ thread, others, hasOlder }: { thread: ThreadSummary; others: string[]; hasOlder: boolean }) {
  if (hasOlder) return <div className="chat-loading-more"><Spinner /></div>;
  return (
    <div className="chat-intro">
      {thread.photo ? <Avatar name={thread.title} src={thread.photo} size={64} /> : thread.isGroup ? <GroupAvatar names={others} size={64} /> : <Avatar name={thread.title} size={64} />}
      <strong>{thread.title}</strong>
      <small>The start of your conversation{thread.firstTime ? ` · ${fullDate(thread.firstTime)}` : ''}</small>
    </div>
  );
}

async function fetchMessages(threadId: string, start: number, end: number): Promise<MessagePage> {
  const r = await ask(`/api/threads/${threadId}/messages?start=${start}&limit=${end - start}`);
  if (!r.ok) throw new Error((await r.json().catch(() => null))?.error ?? `${r.status} ${r.statusText}`);
  return (await r.json()) as MessagePage;
}

export function ChatView({ thread, variant, initialIndex, onToggleInfo, onToggleSearch, onToggleAsk, register, backTo, onSimulate, onListen, speaking, footer, onPick }: Props) {
  const isMe = useIsMe();
  // The exports can be read again while this page is open, and the chat may then be longer or shorter.
  // Every answer from the server says how long it is now, and that is what counts.
  const [total, setTotal] = useState(thread.messageCount);
  const totalRef = useRef(total);
  totalRef.current = total;
  const [win, setWin] = useState<Window | null>(null);
  const [highlight, setHighlight] = useState<number | null>(initialIndex ?? null);
  const [notice, setNotice] = useState<string | null>(null);
  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(() => setNotice(null), 5000);
    return () => clearTimeout(t);
  }, [notice]);
  const [atBottom, setAtBottom] = useState(true);
  const [atTop, setAtTop] = useState(false);
  const scroller = useRef<HTMLDivElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const rows = useRef<HTMLDivElement>(null);
  /** The message to hold in view after opening or jumping, while pictures around it still load.
   *  Cleared as soon as you scroll yourself. */
  const pin = useRef<{ index: number; align: Align } | null>(null);
  const winRef = useRef<Window | null>(null);
  winRef.current = win;
  /** The slice (its epoch) each end is loading for, so a load for a slice we left never blocks the new one. */
  const busy = useRef({ older: 0, newer: 0 });

  /** What could not be opened, and why. Tried again by the button, and by itself every few seconds. */
  const [lost, setLost] = useState<{ index: number; align: Align; why: string } | null>(null);
  const opening = useRef(0); // counts openings, so a slow one never replaces a newer one

  /** Start a fresh slice around one message (or at the newest message). */
  const openAt = useCallback(
    async (index: number, align: Align) => {
      const total = totalRef.current;
      const start = align === 'end' ? Math.max(0, total - PAGE) : align === 'start' ? index : Math.max(0, index - PAGE / 2);
      const end = align === 'end' ? total : Math.min(total, index + (align === 'start' ? PAGE : PAGE / 2));
      const turn = ++opening.current;
      let page: MessagePage;
      try {
        page = await fetchMessages(thread.id, start, end);
      } catch (e) {
        if (turn === opening.current) setLost({ index, align, why: (e as Error).message });
        return;
      }
      if (turn !== opening.current) return;
      setLost(null);
      setTotal(page.total);
      pin.current = { index, align };
      setWin((w) => ({ first: page.start, items: page.messages, epoch: (w?.epoch ?? 0) + 1 }));
    },
    [thread.id],
  );

  useEffect(() => {
    const total = totalRef.current;
    if (!total) return;
    if (initialIndex !== undefined) openAt(Math.min(Math.max(0, initialIndex), total - 1), 'center');
    else openAt(total - 1, 'end');
  }, [openAt, initialIndex]);

  /** The chat changed length, so the loaded messages have other places now: open it again around the one on screen. */
  const reopen = useCallback(
    async (now: number) => {
      const w = winRef.current;
      const box = scroller.current?.getBoundingClientRect();
      const row = box ? [...(rows.current?.children ?? [])].findIndex((r) => r.getBoundingClientRect().bottom > box.top + 8) : -1;
      const msg = w?.items[row];
      const turn = opening.current;
      const found = msg && (await get<{ index: number }>(`/api/threads/${thread.id}/find?m=${messageKey(msg.id)}`).catch(() => null));
      if (turn !== opening.current) return; // you jumped somewhere else meanwhile
      totalRef.current = now;
      setTotal(now);
      if (now) openAt(found ? found.index : Math.min((w?.first ?? 0) + Math.max(0, row), now - 1), 'center');
    },
    [thread.id, openAt],
  );

  useEffect(() => {
    if (!lost) return;
    const t = setTimeout(() => openAt(lost.index, lost.align), 4000);
    return () => clearTimeout(t);
  }, [lost, openAt]);

  // Browsers do not anchor at the very top, and some not at all: there, hold the message that
  // was on top in place ourselves when the loaded messages change.
  const held = useRef<{ row: Element; top: number } | null>(null);
  const hold = useCallback(() => {
    const el = scroller.current;
    held.current = null;
    if (!el || pin.current || (ANCHORS && el.scrollTop > 0)) return;
    const edge = el.getBoundingClientRect().top;
    const row = [...(rows.current?.children ?? [])].find((r) => r.getBoundingClientRect().bottom > edge);
    if (row) held.current = { row, top: row.getBoundingClientRect().top };
  }, []);

  const loadOlder = useCallback(async () => {
    const w = winRef.current;
    if (!w || w.first === 0 || busy.current.older === w.epoch) return;
    busy.current.older = w.epoch;
    const page = await fetchMessages(thread.id, Math.max(0, w.first - PAGE), w.first).catch(() => null);
    if (!page) {
      if (busy.current.older === w.epoch) busy.current.older = 0; // the next scroll tries again
      return;
    }
    if (page.total !== totalRef.current) return reopen(page.total);
    const older = page.messages;
    hold();
    setWin((cur) => {
      if (!cur || cur.epoch !== w.epoch || cur.first !== w.first) return cur;
      let items = [...older, ...cur.items];
      if (items.length > MAX_KEPT) items = items.slice(0, MAX_KEPT); // drop the far (newest) end
      return { ...cur, first: cur.first - older.length, items };
    });
    if (busy.current.older === w.epoch) busy.current.older = 0;
  }, [thread.id, hold, reopen]);

  const loadNewer = useCallback(async () => {
    const w = winRef.current;
    if (!w || w.first + w.items.length >= total || busy.current.newer === w.epoch) return;
    busy.current.newer = w.epoch;
    const from = w.first + w.items.length;
    const page = await fetchMessages(thread.id, from, Math.min(total, from + PAGE)).catch(() => null);
    if (!page) {
      if (busy.current.newer === w.epoch) busy.current.newer = 0;
      return;
    }
    if (page.total !== totalRef.current) return reopen(page.total);
    const newer = page.messages;
    hold();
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
    if (busy.current.newer === w.epoch) busy.current.newer = 0;
  }, [thread.id, total, hold, reopen]);

  /** Scroll to the pinned message, if there is one. */
  const place = useCallback(() => {
    const el = scroller.current;
    const at = pin.current;
    if (!el || !at) return;
    if (at.align === 'start') el.scrollTop = 0;
    else if (at.align === 'end') el.scrollTop = el.scrollHeight;
    else {
      const row = rows.current?.children[at.index - (winRef.current?.first ?? 0)];
      if (!row) return;
      const r = row.getBoundingClientRect();
      const box = el.getBoundingClientRect();
      el.scrollTop += r.top - box.top - Math.max(0, (box.height - r.height) / 2);
    }
  }, []);
  const unpin = useCallback(() => {
    pin.current = null;
  }, []);

  /** Fetch more when an end is near, and note whether we are at one. */
  const onScroll = useCallback(() => {
    const el = scroller.current;
    if (!el) return;
    const below = el.scrollHeight - el.scrollTop - el.clientHeight;
    setAtTop(el.scrollTop < END_THRESHOLD);
    setAtBottom(below < END_THRESHOLD);
    if (el.scrollTop < LOAD_AHEAD) loadOlder();
    if (below < LOAD_AHEAD) loadNewer();
  }, [loadOlder, loadNewer]);

  const listKey = win ? `${thread.id}:${win.epoch}` : null;
  useLayoutEffect(() => {
    if (!listKey || !content.current) return;
    place();
    // Runs at once, and again whenever messages are added or a picture gets its size.
    const watch = new ResizeObserver(() => {
      place();
      onScroll();
    });
    watch.observe(content.current);
    return () => watch.disconnect();
  }, [listKey, place, onScroll]);

  useLayoutEffect(() => {
    const h = held.current;
    held.current = null;
    if (h?.row.isConnected && scroller.current) scroller.current.scrollTop += h.row.getBoundingClientRect().top - h.top;
  }, [win]);

  const reveal = useCallback(
    (index: number) => {
      const w = winRef.current;
      if (w && index >= w.first && index < w.first + w.items.length) {
        pin.current = { index, align: 'center' };
        place();
      } else {
        openAt(index, 'center');
      }
    },
    [openAt, place],
  );

  const currentIndex = useCallback(() => {
    const w = winRef.current;
    const box = scroller.current?.getBoundingClientRect();
    if (!w || !box || !rows.current) return null;
    const i = [...rows.current.children].findIndex((r) => r.getBoundingClientRect().bottom > box.top + 8);
    return i < 0 ? null : w.first + i;
  }, []);

  const jumpTo = useCallback(
    (index: number) => {
      const w = winRef.current;
      setHighlight(index);
      if (w && index >= w.first && index < w.first + w.items.length) {
        pin.current = { index, align: 'center' };
        place();
      } else {
        openAt(index, 'center');
      }
    },
    [openAt, place],
  );

  /** Glide to the end if it is near, else go there at once. */
  const goToEnd = useCallback(
    (index: number, align: 'start' | 'end') => {
      const el = scroller.current;
      if (!el) return;
      const top = align === 'start' ? 0 : el.scrollHeight - el.clientHeight;
      if (Math.abs(top - el.scrollTop) < 4 * el.clientHeight) {
        pin.current = null;
        el.scrollTo({ top, behavior: 'smooth' });
      } else {
        pin.current = { index, align };
        place();
      }
    },
    [place],
  );

  const scrollToLatest = useCallback(() => {
    const w = winRef.current;
    if (w && w.first + w.items.length >= total) {
      goToEnd(total - 1, 'end');
    } else {
      openAt(total - 1, 'end');
    }
  }, [total, openAt, goToEnd]);

  const scrollToFirst = useCallback(() => {
    const w = winRef.current;
    if (w && w.first === 0) {
      goToEnd(0, 'start');
    } else {
      openAt(0, 'start');
    }
  }, [openAt, goToEnd]);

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
    register({ jumpTo, reveal, currentIndex });
  }, [register, jumpTo, reveal, currentIndex]);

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
          {!!total && (
            <DateJump
              firstTime={thread.firstTime}
              lastTime={thread.lastTime}
              onFirst={scrollToFirst}
              onLatest={scrollToLatest}
              onPick={async (picked) => {
                let hit: { index: number; time: number | null };
                try {
                  hit = await get(`/api/threads/${thread.id}/index-at?time=${picked}`);
                } catch (e) {
                  return setNotice((e as Error).message);
                }
                const { index, time: found } = hit;
                jumpTo(index);
                // Say so when that day had no messages and we landed on another day.
                const day = (t: number) => new Date(t).toDateString();
                if (found && day(found) !== day(picked)) {
                  const when = found < picked ? 'the last one before it' : 'the next one';
                  setNotice(`No messages on ${fullDate(picked)}. Showing ${when}, ${fullDate(found)}.`);
                } else setNotice(null);
              }}
            />
          )}
          {onListen && !!total && <button title="Listen to this chat" aria-label="Listen to this chat" onClick={onListen}><Headphones size={20} /></button>}
          {onSimulate && <button title="Chat with an AI copy of this chat" onClick={onSimulate}><Sparkles size={20} /></button>}
          {onToggleAsk && <button title="Ask the AI about this chat" onClick={onToggleAsk}><MessageCircleQuestionMark size={20} /></button>}
          <button title="Search in conversation" onClick={onToggleSearch}><Search size={20} /></button>
          <button title="Chat info" onClick={onToggleInfo}><Info size={20} /></button>
        </div>
      </header>
      <div className={`chat-body chat-${variant}`}>
        {lost && win && <div className="chat-notice" role="alert" onClick={() => openAt(lost.index, lost.align)}>{lost.why}</div>}
        {notice && !(lost && win) && <div className="chat-notice" role="status" onClick={() => setNotice(null)}>{notice}</div>}
        {!total ? (
          <div className="chat-empty">
            <Avatar name={thread.title} src={thread.photo} size={72} />
            <strong>{thread.title}</strong>
            <p>This chat has no messages in your export.</p>
          </div>
        ) : !win && lost ? (
          <div className="chat-lost" role="alert">
            <strong>Could not open the messages</strong>
            <p>{lost.why}</p>
            <button onClick={() => openAt(lost.index, lost.align)}>Try again</button>
          </div>
        ) : !win ? (
          <Spinner />
        ) : (
          <div key={listKey} ref={scroller} className="chat-scroll" tabIndex={0} onScroll={onScroll} onWheel={unpin} onTouchMove={unpin} onPointerDown={unpin} onKeyDown={unpin}>
            <div ref={content}>
              <ListHeader thread={thread} others={others} hasOlder={win.first > 0} />
              <div ref={rows}>
                {win.items.map((msg, i) => (
                  <MessageRow
                    key={msg.id}
                    msg={msg}
                    prev={win.items[i - 1]}
                    next={win.items[i + 1]}
                    mine={isMe(msg.sender)}
                    isGroup={thread.isGroup}
                    highlight={highlight === win.first + i}
                    speaking={speaking === win.first + i}
                    variant={variant}
                    number={win.first + i + 1}
                    onSelect={onPick && select}
                  />
                ))}
              </div>
              {win.first + win.items.length < total ? <div className="chat-loading-more"><Spinner /></div> : <div style={{ height: 16 }} />}
            </div>
          </div>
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
        {footer ?? (
          <div className="compose-fake">
            This is a memory. You can read it, but not reply.
          </div>
        )}
      </footer>
    </section>
  );
}
