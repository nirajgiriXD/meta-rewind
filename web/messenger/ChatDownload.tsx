import { useEffect, useRef, useState } from 'react';
import { Braces, Download, FileText, Globe } from 'lucide-react';
import { plural } from '../util.ts';

const FORMATS = [
  { id: 'html', Icon: Globe, label: 'Web page', hint: 'Looks like the chat, with photos' },
  { id: 'json', Icon: Braces, label: 'Data', hint: 'Every detail, for other programs' },
  { id: 'txt', Icon: FileText, label: 'Plain text', hint: 'Just the words, opens anywhere' },
];

/** Header button that saves the whole chat as one file (server/export.ts writes it). */
export function ChatDownload({ threadId, messages }: { threadId: string; messages: number }) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => {
      if (!box.current?.contains(e.target as Node)) setOpen(false);
    };
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('pointerdown', away);
    document.addEventListener('keydown', esc);
    return () => {
      document.removeEventListener('pointerdown', away);
      document.removeEventListener('keydown', esc);
    };
  }, [open]);

  return (
    <span className="chat-dl" ref={box}>
      <button title="Download this chat" aria-label="Download this chat" aria-expanded={open} className={open ? 'on' : ''} onClick={() => setOpen((v) => !v)}><Download size={20} /></button>
      {open && (
        <span className="chat-dl-menu">
          <span className="chat-dl-head">
            <strong>Download chat</strong>
            <small>{plural(messages, 'message')}</small>
          </span>
          {FORMATS.map(({ id, Icon, label, hint }) => (
            <a key={id} href={`/api/threads/${threadId}/export?format=${id}`} download onClick={() => setOpen(false)}>
              <span className={`chat-dl-icon ${id}`}><Icon size={19} /></span>
              <span className="chat-dl-text">
                <strong>{label} <em>.{id}</em></strong>
                <small>{hint}</small>
              </span>
              <Download size={16} className="chat-dl-go" aria-hidden />
            </a>
          ))}
        </span>
      )}
    </span>
  );
}
