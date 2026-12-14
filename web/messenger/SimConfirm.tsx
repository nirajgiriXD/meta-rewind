import { useEffect, useRef } from 'react';
import { Sparkles } from 'lucide-react';
import type { ThreadSummary } from '../../server/types.ts';
import { useIsMe } from '../owner.tsx';

/** Asks before opening the AI chat simulator, so nobody starts it by accident. */
export function SimConfirm({ thread, onConfirm, onCancel }: { thread: ThreadSummary; onConfirm: () => void; onCancel: () => void }) {
  const isMe = useIsMe();
  const start = useRef<HTMLButtonElement>(null);
  const others = thread.participants.filter((p) => !isMe(p));
  const who = thread.isGroup ? 'the people in this group' : (others[0] ?? thread.title).split(/\s+/)[0];

  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    start.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCancel();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      before?.focus?.();
    };
  }, [onCancel]);

  return (
    <div className="sim-confirm-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onCancel()}>
      <div className="sim-confirm" role="dialog" aria-modal="true" aria-labelledby="sim-confirm-title" aria-describedby="sim-confirm-text">
        <span className="sim-confirm-icon"><Sparkles size={22} /></span>
        <h2 id="sim-confirm-title">Chat with an AI copy of {thread.isGroup ? thread.title : who}?</h2>
        <p id="sim-confirm-text">
          An AI on this computer will answer the way {who} texted you, learned from your real chat.
          It is not {thread.isGroup ? 'them' : who}, and its messages are not real. Nothing is sent anywhere or added to your export.
        </p>
        <div className="sim-confirm-actions">
          <button className="sim-confirm-cancel" onClick={onCancel}>Cancel</button>
          <button className="sim-confirm-ok" ref={start} onClick={onConfirm}>Start chat</button>
        </div>
      </div>
    </div>
  );
}
