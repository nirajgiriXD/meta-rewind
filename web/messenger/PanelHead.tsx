import type { ReactNode } from 'react';
import { X } from 'lucide-react';

/** The top of a side panel: icon, name, one line about it, and the close button. */
export function PanelHead({ icon, title, sub, onClose, children }: { icon: ReactNode; title: string; sub: ReactNode; onClose: () => void; children?: ReactNode }) {
  return (
    <header className="panel-head">
      <span className="panel-badge">{icon}</span>
      <span className="panel-head-text">
        <h2>{title}</h2>
        <small>{sub}</small>
      </span>
      {children}
      <button className="panel-btn" onClick={onClose} title="Close" aria-label="Close"><X size={18} /></button>
    </header>
  );
}

/** Jumps to a message. On a phone the panel covers the chat, so it closes to show it. */
export const panelJump = (onJump: (i: number) => void, onClose: () => void) => (i: number) => {
  onJump(i);
  if (window.matchMedia('(max-width: 900px)').matches) onClose();
};
