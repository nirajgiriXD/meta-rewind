import { useCallback, useRef, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import type { ChatApp, ThreadPage, ThreadSummary } from '../../server/types.ts';
import { useApi } from '../api.ts';
import { ErrorBox, Spinner } from '../components/Spinner.tsx';
import { MessengerMark } from '../components/Marks.tsx';
import { ChatList } from './ChatList.tsx';
import { ChatView, type ChatViewHandle } from './ChatView.tsx';
import { ChatInfo, ChatSearch } from './ChatInfo.tsx';
import { ChatGalleryContext, useChatGallery } from './ChatGallery.tsx';
import type { Variant } from './MessageRow.tsx';
import '../styles/chat.css';

/** Three-pane chat app. Used as Messenger, and inside Instagram as Direct. */
export function ChatScreen({ app, base, title, variant }: { app: ChatApp; base: string; title: React.ReactNode; variant: Variant }) {
  const { threadId } = useParams();
  const [params] = useSearchParams();
  // Only the open chat is fetched here; the list on the left loads itself page by page.
  // With no chat in the address, open the most recent one.
  const { data: newest, error: newestError } = useApi<ThreadPage>(threadId ? null : `/api/threads?app=${app}&limit=1`);
  const activeId = threadId ?? newest?.threads[0]?.id;
  const { data: active, error: activeError } = useApi<ThreadSummary>(activeId ? `/api/threads/${activeId}` : null);
  const error = newestError ?? activeError;
  const [panel, setPanel] = useState<'info' | 'search' | null>(null);
  const handle = useRef<ChatViewHandle | null>(null);
  const register = useCallback((h: ChatViewHandle) => {
    handle.current = h;
  }, []);
  const jump = useCallback((i: number) => handle.current?.jumpTo(i), []);
  const gallery = useChatGallery(active?.id, jump);

  const at = params.get('at');
  const waiting = !error && (threadId ? !active : !newest || (!!activeId && !active));

  return (
    <ChatGalleryContext.Provider value={gallery.open}>
    {/* has-open: a chat is in the address. On a phone that chat fills the screen; without one, the list does. */}
    <div className={`chat-app chat-app-${variant}${panel ? ' with-panel' : ''}${threadId ? ' has-open' : ''}`}>
      <ChatList app={app} activeId={activeId} base={base} title={title} />
      {waiting ? (
        <section className="chat"><Spinner label="Opening chat…" /></section>
      ) : active ? (
        <ChatView
          key={`${active.id}:${at ?? ''}`}
          thread={active}
          variant={variant}
          backTo={base}
          initialIndex={at !== null ? Number(at) : undefined}
          register={register}
          onToggleInfo={() => setPanel((p) => (p === 'info' ? null : 'info'))}
          onToggleSearch={() => setPanel((p) => (p === 'search' ? null : 'search'))}
        />
      ) : (
        <section className="chat chat-none">
          {error && !threadId ? <ErrorBox error={error} /> : <p>{threadId ? 'Chat not found.' : 'No chats in your export.'}</p>}
          {threadId && <Link to={base}>Back to chats</Link>}
        </section>
      )}
      {active && panel === 'info' && <ChatInfo key={active.id} thread={active} onJump={jump} onClose={() => setPanel(null)} />}
      {active && panel === 'search' && <ChatSearch key={active.id} thread={active} onJump={jump} onClose={() => setPanel(null)} />}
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
