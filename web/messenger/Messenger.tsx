import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import type { ChatApp, Message, ThreadPage, ThreadSummary } from '../../server/types.ts';
import { keyFromHash, messageKey } from '../../server/message-key.ts';
import { get, useApi } from '../api.ts';
import { pref, setPref } from '../saved.ts';
import { ErrorBox, Spinner } from '../components/Spinner.tsx';
import { MessengerMark } from '../components/Marks.tsx';
import { ChatList } from './ChatList.tsx';
import { ChatView, type ChatViewHandle } from './ChatView.tsx';
import { ChatInfo } from './ChatInfo.tsx';
import { ChatSearch } from './ChatSearch.tsx';
import { ChatAsk } from './ChatAsk.tsx';
import { ListenPlayer, ListenSetup, type ListenSettings } from './ChatListen.tsx';
import { SimChat } from './SimChat.tsx';
import { SimConfirm } from './SimConfirm.tsx';
import { ChatGalleryContext, useChatGallery } from './ChatGallery.tsx';
import { PaneResizer, usePaneWidths } from './PaneResize.tsx';
import type { Variant } from './MessageRow.tsx';
import '../styles/chat.css';

/** Three-pane chat app. Used as Messenger, and inside Instagram as Direct. */
export function ChatScreen({ app, base, title, variant }: { app: ChatApp; base: string; title: React.ReactNode; variant: Variant }) {
  const { threadId } = useParams();
  const [params, setParams] = useSearchParams();
  // ?simulate: the AI chat simulator replaces the real chat (server/sim).
  const simulate = params.has('simulate');
  const setSimulate = (on: boolean) =>
    setParams((p) => {
      const next = new URLSearchParams(p);
      if (on) next.set('simulate', '');
      else next.delete('simulate');
      next.delete('at');
      return next;
    });
  // Only the open chat is fetched here; the list on the left loads itself page by page.
  // With no chat in the address, open the one you last opened, or else the most recent one.
  const lastKey = `lastChat.${app}`;
  const [last, setLast] = useState(() => pref<string>(lastKey) ?? null);
  const { data: newest, error: newestError } = useApi<ThreadPage>(threadId || last ? null : `/api/threads?app=${app}&limit=1`);
  const activeId = threadId ?? last ?? newest?.threads[0]?.id;
  const { data: active, error: activeError } = useApi<ThreadSummary>(activeId ? `/api/threads/${activeId}` : null);
  const error = newestError ?? activeError;
  useEffect(() => {
    if (!threadId || active?.id !== threadId) return;
    setLast(threadId);
    if (pref(lastKey) !== threadId) setPref(lastKey, threadId);
  }, [threadId, active?.id, lastKey]);
  // The remembered chat is gone from the exports: forget it and open the most recent one.
  useEffect(() => {
    if (!threadId && last && activeError) {
      setPref(lastKey, null);
      setLast(null);
    }
  }, [threadId, last, activeError, lastKey]);
  const [panel, setPanel] = useState<'info' | 'search' | 'ask' | null>(null);
  const [askSim, setAskSim] = useState(false);
  // Listening: the setup window (with where you are in the chat now), then the player.
  const [listenSetup, setListenSetup] = useState<{ here: number | null } | null>(null);
  const [listening, setListening] = useState<{ thread: string; settings: ListenSettings; start: number } | null>(null);
  const [speaking, setSpeaking] = useState<number | null>(null);
  const cancelSim = useCallback(() => setAskSim(false), []);
  const handle = useRef<ChatViewHandle | null>(null);
  const register = useCallback((h: ChatViewHandle) => {
    handle.current = h;
  }, []);
  const jump = useCallback((i: number) => handle.current?.jumpTo(i), []);
  // Opening another chat stops the reading.
  useEffect(() => {
    if (listening && listening.thread !== activeId) setListening(null);
  }, [listening, activeId]);
  const onLine = useCallback((i: number | null, follow: boolean) => {
    setSpeaking(i);
    if (i !== null && follow) handle.current?.reveal(i);
  }, []);
  const gallery = useChatGallery(active?.id, jump);
  const appEl = useRef<HTMLDivElement>(null);
  usePaneWidths(appEl);
  const showPanel = !!active && !simulate && !!panel;

  // #m-…: a link to one message (server/message-key.ts). Clicking a message puts its link in the
  // address, so it can be bookmarked, and clicking it again takes the link away. Opening such a
  // link scrolls to that message.
  const { hash, search } = useLocation();
  const nav = useNavigate();
  const hashKey = keyFromHash(hash);
  // The address we wrote ourselves by clicking: the chat is already showing that spot, so it is not reopened.
  const own = useRef<string | null>(null);
  const lastActive = useRef(activeId);
  if (lastActive.current !== activeId) {
    lastActive.current = activeId;
    own.current = null;
  }
  const isOwn = search + hash === own.current;
  const hashNow = useRef(hash);
  hashNow.current = hash;
  const [linked, setLinked] = useState<{ thread: string; key: string; index: number | null } | null>(null);
  const resolving = !!activeId && !!hashKey && !isOwn && !(linked?.thread === activeId && linked.key === hashKey);
  useEffect(() => {
    if (!resolving || !activeId || !hashKey) return;
    let gone = false;
    get<{ index: number }>(`/api/threads/${activeId}/find?m=${hashKey}`).then(
      (r) => !gone && setLinked({ thread: activeId, key: hashKey, index: r.index }),
      () => !gone && setLinked({ thread: activeId, key: hashKey, index: null }), // gone from the export: open as usual
    );
    return () => {
      gone = true;
    };
  }, [resolving, activeId, hashKey]);
  /** Links the clicked message, or unlinks it when it is the one already linked. True when linked. */
  const pick = useCallback(
    (msg: Message) => {
      const h = `#m-${messageKey(msg.id)}`;
      const next = hashNow.current === h ? '' : h;
      own.current = search + next;
      nav({ search, hash: next }, { replace: true });
      return next !== '';
    },
    [nav, search],
  );
  // Where the chat opened from a link. Kept while the address changes only by our own clicks.
  const linkedIndex = linked && linked.thread === activeId && (isOwn || linked.key === hashKey) ? linked.index : null;

  const at = params.get('at');
  const startAt = linkedIndex ?? (at !== null ? Number(at) : undefined);
  const waiting = !error && (resolving || (threadId || last ? !active : !newest || (!!activeId && !active)));

  return (
    <ChatGalleryContext.Provider value={gallery.open}>
    {/* has-open: a chat is in the address. On a phone that chat fills the screen; without one, the list does. */}
    <div className={`chat-app chat-app-${variant}${panel ? ' with-panel' : ''}${threadId ? ' has-open' : ''}`} ref={appEl}>
      <ChatList app={app} activeId={activeId} base={base} title={title} />
      <PaneResizer pane="list" app={appEl} />
      {showPanel && <PaneResizer pane="panel" app={appEl} />}
      {waiting ? (
        <section className="chat"><Spinner label="Opening chat…" /></section>
      ) : active && simulate ? (
        <SimChat key={active.id} thread={active} variant={variant} onExit={() => setSimulate(false)} />
      ) : active ? (
        <ChatView
          key={`${active.id}:${startAt ?? ''}`}
          thread={active}
          variant={variant}
          backTo={base}
          initialIndex={startAt}
          onPick={pick}
          register={register}
          onToggleInfo={() => setPanel((p) => (p === 'info' ? null : 'info'))}
          onToggleSearch={() => setPanel((p) => (p === 'search' ? null : 'search'))}
          onToggleAsk={() => setPanel((p) => (p === 'ask' ? null : 'ask'))}
          onSimulate={() => setAskSim(true)}
          onListen={() => setListenSetup({ here: handle.current?.currentIndex() ?? null })}
          speaking={listening?.thread === active.id ? speaking : null}
          footer={
            listening?.thread === active.id ? (
              <ListenPlayer
                key={`${listening.start}:${JSON.stringify(listening.settings.voices)}`}
                thread={active}
                settings={listening.settings}
                start={listening.start}
                onLine={onLine}
                onClose={() => setListening(null)}
              />
            ) : undefined
          }
        />
      ) : (
        <section className="chat chat-none">
          {error && !threadId ? <ErrorBox error={error} /> : <p>{threadId ? 'Chat not found.' : 'No chats in your export.'}</p>}
          {threadId && <Link to={base}>Back to chats</Link>}
        </section>
      )}
      {active && !simulate && panel === 'info' && <ChatInfo key={active.id} thread={active} onJump={jump} onClose={() => setPanel(null)} />}
      {active && !simulate && panel === 'search' && <ChatSearch key={active.id} thread={active} onJump={jump} onClose={() => setPanel(null)} />}
      {active && !simulate && panel === 'ask' && <ChatAsk key={active.id} thread={active} onJump={jump} onClose={() => setPanel(null)} />}
      {active && askSim && !simulate && (
        <SimConfirm
          thread={active}
          onCancel={cancelSim}
          onConfirm={() => {
            setAskSim(false);
            setPanel(null);
            setSimulate(true);
          }}
        />
      )}
      {active && listenSetup && (
        <ListenSetup
          thread={active}
          hereIndex={listenSetup.here}
          onCancel={() => setListenSetup(null)}
          onStart={(settings, start) => {
            setListenSetup(null);
            setListening({ thread: active.id, settings, start });
          }}
        />
      )}
      {gallery.element}
    </div>
    </ChatGalleryContext.Provider>
  );
}

export default function Messenger() {
  return (
    <div className="messenger-page">
      <ChatScreen
        app="messenger"
        base="/messenger"
        variant="messenger"
        title={<><MessengerMark size={28} /> Chats</>}
      />
    </div>
  );
}
