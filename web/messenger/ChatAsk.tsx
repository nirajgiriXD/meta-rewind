import { useEffect, useRef, useState } from 'react';
import { ArrowUp, Check, ChevronDown, Copy, MessageCircleQuestionMark, Pencil, RotateCw, Sparkles, Square, SquarePen, Trash2, X } from 'lucide-react';
import type { ThreadSummary } from '../../server/types.ts';
import type { AskSource, AskTurn, SimStatus } from '../../server/sim/types.ts';
import { useIsMe } from '../owner.tsx';
import { fullDate } from '../util.ts';
import { AiLine, readEvents } from './SimChat.tsx';
import '../styles/sim.css';

// Ask the local AI questions about the open chat (server/sim/ask.ts). The answer cites the
// real messages it used as [1], [2]…; clicking one jumps there. Kept in this browser only.
// Each question can be copied, edited (which asks it again and drops the answers after it) or
// deleted, and each answer copied or asked again.

interface Asked {
  question: string;
  answer: string;
  sources: AskSource[];
  error?: string;
}

const store = (id: string) => `meta-rewind-ask:${id}`;
const noCites = (s: string) => s.replace(/\*\*/g, '').replace(/\s*\[\d+(?:\s*,\s*\d+)*\]/g, '');

/** A small button that copies text, and shows a tick for a moment after. */
function CopyButton({ text, label }: { text: string; label: string }) {
  const [done, setDone] = useState(false);
  useEffect(() => {
    if (!done) return;
    const t = setTimeout(() => setDone(false), 1500);
    return () => clearTimeout(t);
  }, [done]);
  return (
    <button
      className="ask-act"
      title={done ? 'Copied' : label}
      aria-label={done ? 'Copied' : label}
      onClick={() => navigator.clipboard.writeText(text).then(() => setDone(true), () => {})}
    >
      {done ? <Check size={15} /> : <Copy size={15} />}
    </button>
  );
}

/** The question, changed in place. Sending it asks again. */
function EditQuestion({ text, later, onCancel, onSend }: { text: string; later: number; onCancel: () => void; onSend: (q: string) => void }) {
  const [value, setValue] = useState(text);
  const box = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    el.focus();
    el.setSelectionRange(el.value.length, el.value.length);
  }, []);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${el.scrollHeight}px`;
  }, [value]);
  const send = () => value.trim() && onSend(value.trim());
  return (
    <div className="ask-edit">
      <textarea
        ref={box}
        value={value}
        aria-label="Edit your question"
        onChange={(e) => setValue(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Escape') onCancel();
          else if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
            e.preventDefault();
            send();
          }
        }}
      />
      {later > 0 && <small>The {later === 1 ? 'question' : `${later} questions`} after this one will be removed.</small>}
      <div className="ask-edit-actions">
        <button onClick={onCancel}>Cancel</button>
        <button className="on" onClick={send} disabled={!value.trim()}>Send</button>
      </div>
    </div>
  );
}

function loadSaved(id: string): Asked[] {
  try {
    const s = JSON.parse(localStorage.getItem(store(id)) ?? '[]') as Asked[];
    return Array.isArray(s) ? s.filter((x) => typeof x?.question === 'string') : [];
  } catch {
    return [];
  }
}

function suggestions(thread: ThreadSummary, others: string[]): string[] {
  if (thread.isGroup) return ['Who is the most outgoing here?', 'Who is the quietest?', 'Who usually starts the conversation?', 'What nicknames do people use here?', 'What do we talk about most?'];
  const first = (others[0] ?? thread.title).split(/\s+/)[0];
  return [`Where did ${first} go to school?`, `What nickname does ${first} call me?`, `Who is more outgoing, me or ${first}?`, 'Who usually texts first?', 'What do we talk about most?'];
}

/** The answer's text with each [n] turned into a link to the real message. */
function AnswerText({ text, sources, onJump, live }: { text: string; sources: AskSource[]; onJump: (i: number) => void; live?: boolean }) {
  const parts = text.replace(/\*\*/g, '').split(/(\[\d+(?:\s*,\s*\d+)*\])/g);
  return (
    <p className="ask-answer">
      {parts.map((part, i) => {
        const nums = /^\[([\d,\s]+)\]$/.exec(part)?.[1].split(',').map((n) => Number(n.trim()));
        if (!nums) return part;
        return nums.map((n) => {
          const s = sources.find((x) => x.n === n);
          return s ? (
            <button key={`${i}-${n}`} className="ask-cite" onClick={() => onJump(s.index)} title={`${s.sender}, ${fullDate(s.time)}: ${s.text}`}>{n}</button>
          ) : null;
        });
      })}
      {live && <span className="ask-caret" aria-hidden />}
    </p>
  );
}

function Sources({ sources, onJump }: { sources: AskSource[]; onJump: (i: number) => void }) {
  if (!sources.length) return null;
  return (
    <details className="ask-sources">
      <summary>
        <span>{sources.length} {sources.length === 1 ? 'message' : 'messages'} from the chat</span>
        <ChevronDown size={15} className="ask-sources-chev" aria-hidden />
      </summary>
      <ul>
        {sources.map((s) => (
          <li key={s.n}>
            <button onClick={() => onJump(s.index)}>
              <span className="ask-cite">{s.n}</span>
              <span>
                <strong>{s.sender}</strong> <small>{fullDate(s.time)}</small>
                <span className="hit-text">{s.text}</span>
              </span>
            </button>
          </li>
        ))}
      </ul>
    </details>
  );
}

export function ChatAsk({ thread, onJump, onClose }: { thread: ThreadSummary; onJump: (i: number) => void; onClose: () => void }) {
  const isMe = useIsMe();
  const [status, setStatus] = useState<SimStatus | null>(null);
  const [items, setItems] = useState<Asked[]>(() => loadSaved(thread.id));
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const [step, setStep] = useState<string | null>(null);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [editing, setEditing] = useState<number | null>(null);
  const abort = useRef<AbortController | null>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const others = thread.participants.filter((p) => !isMe(p));

  useEffect(() => {
    let live = true;
    fetch('/api/sim/status').then((r) => r.json()).then((s: SimStatus) => live && setStatus(s), () => live && setStatus({ ok: false, provider: '?', error: 'Could not ask the server.' }));
    return () => {
      live = false;
      abort.current?.abort();
    };
  }, []);

  useEffect(() => {
    try {
      const done = items.filter((x) => x.answer || x.error);
      if (done.length) localStorage.setItem(store(thread.id), JSON.stringify(done.slice(-30)));
      else localStorage.removeItem(store(thread.id));
    } catch { /* storage full or blocked: answers just are not kept */ }
  }, [thread.id, items]);

  useEffect(() => {
    const el = scroller.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [items, step]);

  useEffect(() => {
    if (!window.matchMedia('(max-width: 900px)').matches) input.current?.focus();
  }, []);

  const update = (fn: (a: Asked) => Asked) => setItems((xs) => (xs.length ? [...xs.slice(0, -1), fn(xs[xs.length - 1])] : xs));

  /** Asks a question. With `at`, it takes the place of question `at`, and the ones after it go. */
  const askNow = async (question: string, at = items.length) => {
    if (!question || busy) return;
    const history: AskTurn[] = items.slice(0, at).filter((x) => x.answer && !x.error).slice(-4).map((x) => ({ question: x.question, answer: x.answer }));
    setItems((xs) => [...xs.slice(0, at), { question, answer: '', sources: [] }]);
    setEditing(null);
    if (at === items.length) setDraft('');
    const ctl = new AbortController();
    abort.current = ctl;
    setBusy(true);
    setStep('Starting…');
    try {
      const res = await fetch(`/api/sim/${thread.id}/ask`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ question, history }),
        signal: ctl.signal,
      });
      for await (const ev of readEvents(res)) {
        if (ev.type === 'status') setStep(ev.text);
        else if (ev.type === 'progress') setProgress({ done: ev.done, total: ev.total });
        else if (ev.type === 'sources') update((a) => ({ ...a, sources: ev.sources }));
        else if (ev.type === 'delta') {
          setStep(null);
          setProgress(null);
          update((a) => ({ ...a, answer: a.answer + ev.text }));
        } else if (ev.type === 'done' && ev.answer !== undefined) update((a) => ({ ...a, answer: ev.answer! }));
        else if (ev.type === 'error') update((a) => ({ ...a, error: ev.error }));
      }
    } catch (e) {
      if (!ctl.signal.aborted) update((a) => ({ ...a, error: (e as Error).message }));
    } finally {
      if (abort.current === ctl) abort.current = null;
      setBusy(false);
      setStep(null);
      setProgress(null);
    }
  };

  const stop = () => {
    abort.current?.abort();
    abort.current = null;
    setBusy(false);
    setStep(null);
    setProgress(null);
    update((a) => (a.answer ? a : { ...a, error: 'Stopped.' }));
  };

  const clear = () => {
    if (busy) stop();
    setEditing(null);
    setItems([]);
  };

  const remove = (i: number) => {
    setEditing(null);
    setItems((xs) => xs.filter((_, k) => k !== i));
  };

  // On a phone the panel covers the chat: close it to show the message.
  const jump = (i: number) => {
    onJump(i);
    if (window.matchMedia('(max-width: 900px)').matches) onClose();
  };

  const off = status?.ok === false;
  const who = thread.isGroup ? thread.title : (others[0] ?? thread.title).split(/\s+/)[0];
  const send = () => askNow(draft.trim());
  return (
    <aside className="chat-info ask">
      <header className="ask-head">
        <span className="ask-badge"><Sparkles size={16} /></span>
        <span className="ask-head-text">
          <h2>Ask about this chat</h2>
          <small>
            {!status ? 'Looking for a local AI…' : off ? 'No local AI found' : <><span className="sim-dot" /> {status.model ?? status.provider} · on this computer</>}
          </small>
        </span>
        <button className="panel-btn" onClick={clear} title="New questions (clears these)" aria-label="New questions" disabled={!items.length}><SquarePen size={16} /></button>
        <button className="panel-btn" onClick={onClose} title="Close" aria-label="Close"><X size={18} /></button>
      </header>
      <div className="ask-scroll" ref={scroller}>
        {!items.length && (
          <div className="ask-intro">
            <span className="ask-hero"><MessageCircleQuestionMark size={26} /></span>
            <h3>What do you want to know?</h3>
            <p>Ask anything about your chat with {who}. The AI reads every message, then answers with links to the real ones.</p>
            <div className="ask-ideas">
              {suggestions(thread, others).map((s) => (
                <button key={s} onClick={() => askNow(s)} disabled={busy || off}>
                  <span>{s}</span>
                  <ArrowUp size={15} aria-hidden />
                </button>
              ))}
            </div>
          </div>
        )}
        {items.map((a, i) => {
          const running = busy && i === items.length - 1;
          return (
            <div key={i} className="ask-item">
              {editing === i ? (
                <EditQuestion text={a.question} later={items.length - 1 - i} onCancel={() => setEditing(null)} onSend={(q) => askNow(q, i)} />
              ) : (
                <div className="ask-q-wrap">
                  <p className="ask-q">{a.question}</p>
                  <div className="ask-acts ask-q-acts">
                    <CopyButton text={a.question} label="Copy question" />
                    {!busy && (
                      <>
                        <button className="ask-act" onClick={() => setEditing(i)} title="Edit" aria-label="Edit question"><Pencil size={15} /></button>
                        <button className="ask-act" onClick={() => remove(i)} title="Delete" aria-label="Delete question and answer"><Trash2 size={15} /></button>
                      </>
                    )}
                  </div>
                </div>
              )}
              <div className="ask-a">
                <span className="ask-a-icon" aria-hidden><Sparkles size={14} /></span>
                <div className="ask-a-body">
                  {a.answer && <AnswerText text={a.answer} sources={a.sources} onJump={jump} live={running} />}
                  {running && step && (
                    <div className="ask-step" role="status">
                      <span className="ask-step-line"><span className="spinner sim-spin" aria-hidden /> {step}</span>
                      {progress && progress.total > 1 && (
                        <span className="ask-bar" aria-hidden><span style={{ width: `${Math.round((progress.done / progress.total) * 100)}%` }} /></span>
                      )}
                    </div>
                  )}
                  {a.error && <p className="sim-error">{a.error}</p>}
                  {!running && (a.answer || a.error) && (
                    <div className="ask-acts">
                      {a.answer && <CopyButton text={noCites(a.answer)} label="Copy answer" />}
                      {!busy && <button className="ask-act" onClick={() => askNow(a.question, i)} disabled={off} title="Ask again" aria-label="Ask again"><RotateCw size={15} /></button>}
                    </div>
                  )}
                  {!running && <Sources sources={a.sources} onJump={jump} />}
                </div>
              </div>
            </div>
          );
        })}
        {off && <div className="ask-off"><AiLine status={status} /></div>}
      </div>
      <footer className="ask-compose">
        <div className={`ask-box${off ? ' off' : ''}`} onClick={(e) => e.target === e.currentTarget && input.current?.focus()}>
          <textarea
            ref={input}
            rows={1}
            value={draft}
            placeholder={off ? 'Start a local AI to ask' : 'Ask about this chat…'}
            aria-label="Your question"
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault();
                send();
              }
            }}
          />
          <div className="ask-box-row">
            <small className="ask-box-hint">Reads all {thread.messageCount.toLocaleString('en')} messages</small>
            {busy ? (
              <button className="ask-send stop" onClick={stop} title="Stop" aria-label="Stop"><Square size={14} fill="currentColor" /></button>
            ) : (
              <button className="ask-send" onClick={send} disabled={!draft.trim() || off} title="Ask (Enter)" aria-label="Ask"><ArrowUp size={18} /></button>
            )}
          </div>
        </div>
        <small className="ask-foot">The AI runs on this computer and can be wrong. Check the linked messages.</small>
      </footer>
    </aside>
  );
}
