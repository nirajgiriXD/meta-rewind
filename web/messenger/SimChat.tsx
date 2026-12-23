import { useCallback, useEffect, useRef, useState, type SetStateAction } from 'react';
import { BookOpen, RotateCcw, Send, Sparkles, Square, X } from 'lucide-react';
import type { Message, MessagePage, ThreadSummary } from '../../server/types.ts';
import type { ChatProfile, PersonStyle, SimEvent, SimMessage, SimStatus } from '../../server/sim/types.ts';
import { ask } from '../api.ts';
import { useIsMe } from '../owner.tsx';
import { Avatar, GroupAvatar } from '../components/Avatar.tsx';
import { Spinner } from '../components/Spinner.tsx';
import { plural } from '../util.ts';
import { MessageRow, type Variant } from './MessageRow.tsx';
import { useSaved } from '../saved.ts';
import type { SavedSim } from '../../server/saved.ts';
import '../styles/sim.css';

// Chat with an AI copy of the people in a real chat. The server measures how they text and
// answers in their style (server/sim). Simulated messages are kept in the app's database
// (web/saved.ts), never in the export.

const REAL_TAIL = 8;
const NO_SIM: SavedSim = { as: [], messages: [] };

/** Reads server-sent events from a fetch response. */
export async function* readEvents(res: Response): AsyncGenerator<SimEvent> {
  if (!res.ok || !res.body) throw new Error((await res.json().catch(() => null))?.error ?? `${res.status} ${res.statusText}`);
  const reader = res.body.getReader();
  const dec = new TextDecoder();
  let buf = '';
  for (;;) {
    const { value, done } = await reader.read();
    if (done) return;
    buf += dec.decode(value, { stream: true });
    let end: number;
    while ((end = buf.indexOf('\n\n')) !== -1) {
      const block = buf.slice(0, end);
      buf = buf.slice(end + 2);
      const data = block.split('\n').filter((l) => l.startsWith('data:')).map((l) => l.slice(5).trim()).join('');
      if (data) yield JSON.parse(data) as SimEvent;
    }
  }
}

const asMessage = (m: SimMessage, i: number, source: Message['source']): Message => ({
  id: `sim-${i}-${m.time}`,
  sender: m.sender,
  time: m.time,
  text: m.text,
  media: [],
  reactions: [],
  kind: 'text',
  source,
});

function styleSummary(p: PersonStyle): string {
  const bits = [`about ${p.avgWords} words a message`];
  if (p.burst >= 1.6) bits.push(`${p.burst} messages in a row`);
  if (p.shortShare >= 0.6) bits.push('mostly short replies');
  bits.push(p.emojiShare >= 0.1 ? `emoji often${p.topEmojis.length ? ` ${p.topEmojis.slice(0, 3).join('')}` : ''}` : p.emojiShare >= 0.03 ? 'some emoji' : 'rarely emoji');
  if (p.laughs.length) bits.push(`laughs “${p.laughs[0]}”`);
  if (p.scripts.devanagari > 0.1) bits.push('writes in Devanagari');
  return bits.join(' · ');
}

export function SimChat({ thread, variant, onExit }: { thread: ThreadSummary; variant: Variant; onExit: () => void }) {
  const isMe = useIsMe();
  const [status, setStatus] = useState<SimStatus | null>(null);
  const [profile, setProfile] = useState<ChatProfile | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [tail, setTail] = useState<Message[]>([]);
  const [saved, setSaved, ready] = useSaved<SavedSim>(`/api/saved/sim/${thread.id}`, NO_SIM, {
    legacy: `meta-rewind-sim:${thread.id}`,
    isEmpty: (x) => !x.messages.length && !x.as.length,
  });
  const { as, messages } = saved;
  const setAs = (next: string[]) => setSaved((x) => ({ ...x, as: next }));
  const setMessages = useCallback(
    (next: SetStateAction<SimMessage[]>) => setSaved((x) => ({ ...x, messages: typeof next === 'function' ? next(x.messages) : next })),
    [setSaved],
  );
  const [draft, setDraft] = useState('');
  const [partial, setPartial] = useState<string | null>(null); // text the AI is writing right now
  const [busy, setBusy] = useState<'reply' | 'understand' | null>(null);
  const [progress, setProgress] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [showNotes, setShowNotes] = useState(false);
  const abort = useRef<AbortController | null>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);

  const [tries, setTries] = useState(0);
  useEffect(() => {
    let live = true;
    setLoadError(null);
    fetch('/api/sim/status').then((r) => r.json()).then((s: SimStatus) => live && setStatus(s), () => live && setStatus({ ok: false, provider: '?', error: 'Could not ask the server.' }));
    ask(`/api/sim/${thread.id}/profile`)
      .then(async (r) => (r.ok ? r.json() : Promise.reject(new Error((await r.json().catch(() => null))?.error ?? r.statusText))))
      .then((p: ChatProfile) => live && setProfile(p), (e: Error) => live && setLoadError(e.message));
    const start = Math.max(0, thread.messageCount - REAL_TAIL);
    fetch(`/api/threads/${thread.id}/messages?start=${start}&limit=${REAL_TAIL}`)
      .then((r) => r.json())
      .then((p: MessagePage) => live && setTail(p.messages.filter((m) => m.kind !== 'system')), () => {});
    return () => {
      live = false;
      abort.current?.abort();
    };
  }, [thread.id, thread.messageCount, tries]);

  // Everyone else in the chat answers unless you pick fewer.
  const people = profile?.people ?? [];
  const cast = as.filter((n) => people.some((p) => p.name === n));
  const players = cast.length ? cast : people.map((p) => p.name);

  // Always show the newest messages.
  useEffect(() => {
    const el = scroller.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [tail, messages, partial, error, busy]);

  const askReply = useCallback(
    async (transcript: SimMessage[]) => {
      abort.current?.abort();
      const ctl = new AbortController();
      abort.current = ctl;
      setBusy('reply');
      setError(null);
      setPartial('');
      try {
        const res = await ask(`/api/sim/${thread.id}/reply`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ as: cast, transcript }),
          signal: ctl.signal,
        });
        let text = '';
        for await (const ev of readEvents(res)) {
          if (ev.type === 'delta') setPartial((text += ev.text));
          else if (ev.type === 'error') setError(ev.error);
          else if (ev.type === 'done' && ev.messages) setMessages((m) => [...m, ...ev.messages!]);
        }
      } catch (e) {
        if (!ctl.signal.aborted) setError((e as Error).message);
      } finally {
        if (abort.current === ctl) {
          abort.current = null;
          setBusy(null);
          setPartial(null);
        }
      }
    },
    [thread.id, cast, setMessages],
  );

  const send = () => {
    const text = draft.trim();
    if (!text || !profile || busy || !ready) return;
    const next = [...messages, ...text.split(/\n+/).map((t, i) => ({ sender: profile.owner, text: t.trim(), time: Date.now() + i })).filter((m) => m.text)];
    setMessages(next);
    setDraft('');
    askReply(next);
    input.current?.focus();
  };

  const understand = async () => {
    abort.current?.abort();
    const ctl = new AbortController();
    abort.current = ctl;
    setBusy('understand');
    setError(null);
    setProgress('Starting…');
    try {
      const res = await ask(`/api/sim/${thread.id}/understand`, { method: 'POST', signal: ctl.signal });
      for await (const ev of readEvents(res)) {
        if (ev.type === 'progress') setProgress(ev.person ? `Reading ${ev.person}'s messages (${ev.done + 1} of ${ev.total})…` : 'Saving…');
        else if (ev.type === 'error') setError(ev.error);
        else if (ev.type === 'done' && ev.notes) {
          setProfile((p) => (p ? { ...p, notes: ev.notes!, notesFresh: true } : p));
        }
      }
    } catch (e) {
      if (!ctl.signal.aborted) setError((e as Error).message);
    } finally {
      if (abort.current === ctl) {
        abort.current = null;
        setBusy(null);
        setProgress(null);
      }
    }
  };

  // Opening the simulator reads the chat with the AI by itself, once, when there are no
  // notes yet or the chat changed since they were written.
  const autoRead = useRef(false);
  const echo = !!status?.provider.startsWith('Echo');
  const needsRead = !!profile && profile.people.length > 0 && (!Object.keys(profile.notes).length || !profile.notesFresh);
  useEffect(() => {
    if (autoRead.current || !status?.ok || echo || !needsRead || busy) return;
    autoRead.current = true;
    understand();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs once, when everything it needs has loaded
  }, [status, echo, needsRead, busy]);

  const stop = () => {
    abort.current?.abort();
    abort.current = null;
    setBusy(null);
    setPartial(null);
    setProgress(null);
  };

  const reset = () => {
    stop();
    setMessages([]);
    setError(null);
  };

  const source = thread.sources[0] ?? 'facebook';
  const rows = messages.map((m, i) => asMessage(m, i, source));
  // The real chat's last messages, then the AI chat right after, as one conversation.
  const all = [...tail, ...rows];
  const others = thread.participants.filter((p) => !isMe(p));
  const who = players.length === 1 ? players[0] : thread.title;
  const firstName = who.split(/\s+/)[0];
  const hasNotes = !!profile && Object.keys(profile.notes).length > 0;
  const lastIsYou = messages.length > 0 && isMe(messages[messages.length - 1].sender);
  // Shown while the AI writes: its lines so far, without "Name:" labels.
  const partialText = partial?.split('\n').map((l) => l.replace(/^\**[^:*\n]{1,40}\**\s*:\s*/, '')).join('\n').trim();

  const reading = busy === 'understand';
  const notice =
    loadError ? <div className="sim-error sim-lost"><span>{loadError}</span><button onClick={() => setTries((n) => n + 1)}>Try again</button></div>
    : status?.ok === false ? <AiLine status={status} />
    : profile && !people.length ? <p className="sim-error">Nobody else wrote text messages in this chat, so there is no one to simulate.</p>
    : null;

  return (
    <section className={`chat chat-${variant} sim`}>
      <header className="chat-head">
        <button className="chat-back sim-exit" onClick={onExit} title="Back to the real chat" aria-label="Back to the real chat"><X size={22} /></button>
        {thread.photo ? <Avatar name={thread.title} src={thread.photo} size={40} /> : thread.isGroup ? <GroupAvatar names={others} size={40} /> : <Avatar name={thread.title} size={40} />}
        <div className="chat-head-text">
          <strong><Sparkles size={15} className="sim-spark" /> AI {who}</strong>
          <small>
            {reading ? (progress ?? 'Reading the chat…')
              : status?.ok ? `${status.provider}${status.model && !echo ? ` · ${status.model}` : ''}`
              : 'Copied from your real chat'}
          </small>
        </div>
        <div className="chat-head-actions">
          <button title="What the AI learned about them" onClick={() => setShowNotes((v) => !v)} className={showNotes ? 'on' : ''} disabled={!profile || !people.length}><BookOpen size={20} /></button>
          <button title="Start the simulation over" onClick={reset} disabled={!messages.length && busy !== 'reply'}><RotateCcw size={20} /></button>
          <button className="sim-exit-wide" title="Back to the real chat" onClick={onExit}><X size={20} /></button>
        </div>
      </header>
      {thread.isGroup && people.length > 1 && (
        <div className="sim-cast" role="group" aria-label="Who answers">
          <span>Who answers:</span>
          {people.slice(0, 12).map((p) => {
            const on = players.includes(p.name);
            return (
              <button
                key={p.name}
                className={on ? 'on' : ''}
                aria-pressed={on}
                onClick={() => setAs(on ? players.filter((n) => n !== p.name) : [...players, p.name])}
                disabled={on && players.length === 1}
                title={on && players.length === 1 ? 'At least one person answers' : undefined}
              >
                {p.name.split(/\s+/)[0]}
              </button>
            );
          })}
        </div>
      )}
      {showNotes && profile && (
        <div className="sim-panel">
          {people.filter((p) => players.includes(p.name)).slice(0, 6).map((p) => (
            <div key={p.name} className="sim-person">
              <Avatar name={p.name} size={28} />
              <div>
                <strong>{p.name}</strong>
                <small>{plural(p.messages, 'message')} · {styleSummary(p)}</small>
                {profile.notes[p.name] ? <pre className="sim-notes">{profile.notes[p.name]}</pre> : <small>{reading ? 'The AI is reading the chat…' : 'No notes yet.'}</small>}
              </div>
            </div>
          ))}
          {status?.ok && !echo && (
            <div className="sim-panel-foot">
              <small>Answers come from {status.provider}{status.model ? ` (${status.model})` : ''}, on this computer. They are not real.</small>
              <button onClick={understand} disabled={!!busy}>{reading ? 'Reading…' : 'Read the chat again'}</button>
            </div>
          )}
        </div>
      )}
      <div className="chat-body">
        <div className="sim-scroll" ref={scroller}>
          {!profile && !loadError && <Spinner label="Opening…" />}
          {all.map((m, i) => (
            <MessageRow
              key={m.id}
              msg={m}
              prev={all[i - 1]}
              next={all[i + 1]}
              mine={isMe(m.sender)}
              isGroup={thread.isGroup}
              highlight={false}
              variant={variant}
              origin={i < tail.length ? undefined : isMe(m.sender) ? 'Sent in the AI chat' : 'Written by the AI'}
            />
          ))}
          {notice && <div className="sim-notice">{notice}</div>}
          {reading && (
            <div className="sim-reading" role="status">
              <span className="spinner sim-spin" aria-hidden /> {progress ?? 'Reading the chat…'}
            </div>
          )}
          {busy === 'reply' && (
            <div className="row theirs sim-pending" aria-live="polite">
              {partialText ? <div className="bubble text">{partialText}</div> : <div className="bubble sim-typing" aria-label={`${firstName} is typing`}><i /><i /><i /></div>}
            </div>
          )}
          {error && <p className="sim-error sim-error-inline">{error}</p>}
          {!busy && profile && people.length > 0 && status?.ok && (messages.length === 0 || lastIsYou) && (
            <div className="sim-nudge">
              <button onClick={() => askReply(messages)}>{messages.length ? 'Get a reply' : `Let ${firstName} text first`}</button>
            </div>
          )}
        </div>
      </div>
      <footer className="chat-compose sim-compose">
        <textarea
          ref={input}
          rows={1}
          value={draft}
          placeholder={status?.ok === false ? 'Start a local AI to chat' : reading ? 'The AI is reading the chat…' : `Message AI ${firstName}…`}
          aria-label="Your message"
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              send();
            }
          }}
          disabled={!profile || !people.length}
        />
        {busy ? (
          <button className="sim-send" onClick={stop} title="Stop" aria-label="Stop"><Square size={18} /></button>
        ) : (
          <button className="sim-send" onClick={send} disabled={!draft.trim() || !profile || status?.ok === false} title="Send" aria-label="Send"><Send size={18} /></button>
        )}
      </footer>
    </section>
  );
}

export function AiLine({ status }: { status: SimStatus | null }) {
  if (!status) return <p className="sim-ai">Looking for a local AI…</p>;
  if (!status.ok)
    return (
      <div className="sim-ai sim-ai-off">
        <strong>No local AI found.</strong> {status.error}
        <small>Settings go in <code>.env.local</code>: LLM_PROVIDER, LLM_BASE_URL, LLM_MODEL. Your chats never leave this computer.</small>
      </div>
    );
  return (
    <p className="sim-ai">
      <span className="sim-dot" /> {status.provider}{status.model ? ` · ${status.model}` : ''} · runs on this computer
    </p>
  );
}
