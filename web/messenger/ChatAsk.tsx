import { useEffect, useRef, useState } from 'react';
import { MessageCircleQuestionMark, RotateCcw, Send, Square, X } from 'lucide-react';
import type { ThreadSummary } from '../../server/types.ts';
import type { AskSource, AskTurn, SimStatus } from '../../server/sim/types.ts';
import { useIsMe } from '../owner.tsx';
import { fullDate } from '../util.ts';
import { AiLine, readEvents } from './SimChat.tsx';
import '../styles/sim.css';

// Ask the local AI questions about the open chat (server/sim/ask.ts). The answer cites the
// real messages it used as [1], [2]…; clicking one jumps there. Kept in this browser only.

interface Asked {
  question: string;
  answer: string;
  sources: AskSource[];
  error?: string;
}

const store = (id: string) => `meta-rewind-ask:${id}`;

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
function AnswerText({ text, sources, onJump }: { text: string; sources: AskSource[]; onJump: (i: number) => void }) {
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
    </p>
  );
}

function Sources({ sources, onJump }: { sources: AskSource[]; onJump: (i: number) => void }) {
  if (!sources.length) return null;
  return (
    <details className="ask-sources">
      <summary>Based on {sources.length} {sources.length === 1 ? 'moment' : 'moments'} from the chat</summary>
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

  const update = (fn: (a: Asked) => Asked) => setItems((xs) => (xs.length ? [...xs.slice(0, -1), fn(xs[xs.length - 1])] : xs));

  const askNow = async (question: string) => {
    if (!question || busy) return;
    const history: AskTurn[] = items.filter((x) => x.answer && !x.error).slice(-4).map((x) => ({ question: x.question, answer: x.answer }));
    setItems((xs) => [...xs, { question, answer: '', sources: [] }]);
    setDraft('');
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
        else if (ev.type === 'sources') update((a) => ({ ...a, sources: ev.sources }));
        else if (ev.type === 'delta') {
          setStep(null);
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
    }
  };

  const stop = () => {
    abort.current?.abort();
    abort.current = null;
    setBusy(false);
    setStep(null);
    update((a) => (a.answer ? a : { ...a, error: 'Stopped.' }));
  };

  const clear = () => {
    if (busy) stop();
    setItems([]);
  };

  // On a phone the panel covers the chat: close it to show the message.
  const jump = (i: number) => {
    onJump(i);
    if (window.matchMedia('(max-width: 900px)').matches) onClose();
  };

  const off = status?.ok === false;
  return (
    <aside className="chat-info ask">
      <header className="ask-head">
        <h2 className="panel-title"><MessageCircleQuestionMark size={18} /> Ask about this chat</h2>
        <button className="panel-btn" onClick={clear} title="Clear the questions" disabled={!items.length}><RotateCcw size={16} /></button>
        <button className="panel-btn" onClick={onClose} title="Close"><X size={18} /></button>
      </header>
      <div className="ask-scroll" ref={scroller}>
        {!items.length && (
          <div className="ask-intro">
            <p>Ask anything about this chat. The AI searches the messages and answers from them, with links to the real messages.</p>
            <div className="ask-ideas">
              {suggestions(thread, others).map((s) => (
                <button key={s} onClick={() => askNow(s)} disabled={busy || off}>{s}</button>
              ))}
            </div>
          </div>
        )}
        {items.map((a, i) => (
          <div key={i} className="ask-item">
            <p className="ask-q">{a.question}</p>
            {a.answer && <AnswerText text={a.answer} sources={a.sources} onJump={jump} />}
            {busy && i === items.length - 1 && step && (
              <div className="sim-reading ask-step" role="status"><span className="spinner sim-spin" aria-hidden /> {step}</div>
            )}
            {a.error && <p className="sim-error">{a.error}</p>}
            {(!busy || i < items.length - 1) && <Sources sources={a.sources} onJump={jump} />}
          </div>
        ))}
        {off && <div className="ask-off"><AiLine status={status} /></div>}
      </div>
      <footer className="ask-compose sim-compose">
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
              askNow(draft.trim());
            }
          }}
        />
        {busy ? (
          <button className="sim-send" onClick={stop} title="Stop" aria-label="Stop"><Square size={18} /></button>
        ) : (
          <button className="sim-send" onClick={() => askNow(draft.trim())} disabled={!draft.trim() || off} title="Ask" aria-label="Ask"><Send size={18} /></button>
        )}
      </footer>
      <small className="ask-foot">The AI runs on this computer and can be wrong. Check the linked messages.</small>
    </aside>
  );
}
