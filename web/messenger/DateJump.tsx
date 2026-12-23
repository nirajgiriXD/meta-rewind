import { useEffect, useRef, useState } from 'react';
import { ArrowDownToLine, ArrowUpToLine, CalendarSearch, ChevronLeft, ChevronRight } from 'lucide-react';
import { fullDate } from '../util.ts';

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const WEEKDAYS = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'];

const dayStart = (t: number) => new Date(t).setHours(0, 0, 0, 0);
const monthKey = (y: number, m: number) => y * 12 + m;

/**
 * Header button with a small calendar: pick a day to jump to the chat's first message on it.
 * Only days between the first and the last message can be picked. Closes on a click outside
 * or Escape, like the download menu.
 */
export function DateJump({ firstTime, lastTime, onPick, onFirst, onLatest }: {
  firstTime?: number | null;
  lastTime?: number | null;
  onPick: (time: number) => Promise<void>;
  onFirst: () => void;
  onLatest: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [picked, setPicked] = useState<number | null>(null);
  const start = new Date(picked ?? lastTime ?? Date.now());
  const [view, setView] = useState({ y: start.getFullYear(), m: start.getMonth() });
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

  const min = firstTime ? new Date(firstTime) : null;
  const max = lastTime ? new Date(lastTime) : null;
  const minKey = min ? monthKey(min.getFullYear(), min.getMonth()) : -Infinity;
  const maxKey = max ? monthKey(max.getFullYear(), max.getMonth()) : Infinity;
  const key = monthKey(view.y, view.m);
  const go = (k: number) => {
    const c = Math.min(maxKey, Math.max(minKey, k));
    setView({ y: Math.floor(c / 12), m: c % 12 });
  };
  const years = min && max ? Array.from({ length: max.getFullYear() - min.getFullYear() + 1 }, (_, i) => min.getFullYear() + i) : [view.y];

  // The month as weeks: blanks before the 1st, then each day.
  const lead = new Date(view.y, view.m, 1).getDay();
  const count = new Date(view.y, view.m + 1, 0).getDate();
  const cells = [...Array<null>(lead).fill(null), ...Array.from({ length: count }, (_, i) => i + 1)];
  const today = dayStart(Date.now());
  const lo = firstTime ? dayStart(firstTime) : -Infinity;
  const hi = lastTime ? dayStart(lastTime) : Infinity;

  const pick = async (t: number) => {
    setBusy(true);
    setPicked(t);
    try {
      await onPick(t);
      setOpen(false);
    } finally {
      setBusy(false);
    }
  };
  const toEnd = (fn: () => void) => {
    fn();
    setOpen(false);
  };

  return (
    <span className="date-jump" ref={box}>
      <button title="Jump to a date" aria-label="Jump to a date" aria-expanded={open} className={open ? 'on' : ''} onClick={() => setOpen((v) => !v)}>
        <CalendarSearch size={20} />
      </button>
      {open && (
        <span className="date-pop" role="dialog" aria-label="Jump to a date">
          <span className="date-pop-head">
            <strong>Jump to a date</strong>
            {min && max && <small>{fullDate(min.getTime())} – {fullDate(max.getTime())}</small>}
          </span>
          <span className="date-pop-nav">
            <button onClick={() => go(key - 1)} disabled={key <= minKey} title="Previous month" aria-label="Previous month"><ChevronLeft size={18} /></button>
            <select value={view.m} onChange={(e) => go(monthKey(view.y, Number(e.target.value)))} aria-label="Month">
              {MONTHS.map((name, i) => (
                <option key={name} value={i} disabled={monthKey(view.y, i) < minKey || monthKey(view.y, i) > maxKey}>{name}</option>
              ))}
            </select>
            <select value={view.y} onChange={(e) => go(monthKey(Number(e.target.value), view.m))} aria-label="Year">
              {years.map((y) => <option key={y} value={y}>{y}</option>)}
            </select>
            <button onClick={() => go(key + 1)} disabled={key >= maxKey} title="Next month" aria-label="Next month"><ChevronRight size={18} /></button>
          </span>
          <span className={`date-grid${busy ? ' busy' : ''}`} role="grid">
            {WEEKDAYS.map((d) => <span key={d} className="date-wd" aria-hidden>{d}</span>)}
            {cells.map((d, i) => {
              if (d === null) return <span key={`b${i}`} />;
              const t = new Date(view.y, view.m, d).getTime();
              const out = t < lo || t > hi;
              return (
                <button
                  key={d}
                  className={`${t === picked ? 'picked' : ''}${t === today ? ' today' : ''}`}
                  disabled={out || busy}
                  onClick={() => pick(t)}
                  aria-label={fullDate(t)}
                >
                  {d}
                </button>
              );
            })}
          </span>
          <span className="date-pop-ends">
            <button onClick={() => toEnd(onFirst)}><ArrowUpToLine size={15} /> First message</button>
            <button onClick={() => toEnd(onLatest)}><ArrowDownToLine size={15} /> Latest</button>
          </span>
        </span>
      )}
    </span>
  );
}
