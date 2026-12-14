import { useEffect, useState } from 'react';
import { NavLink, useLocation } from 'react-router-dom';
import { BarChart3, CalendarHeart, Home, Moon, Search, Sun } from 'lucide-react';
import { FacebookMark, InstagramMark, MessengerMark } from './Marks.tsx';
import { useOverview } from '../owner.tsx';
import { useTheme } from '../theme.ts';

/** Small floating switcher, present on every screen, to hop between the three apps. */
export function RewindDock() {
  const o = useOverview();
  const [theme, toggleTheme] = useTheme();
  const hidden = useHideOnScroll();
  const has = (p: string) => o.sources.some((s) => s.platform === p);
  return (
    <nav className={`dock${hidden ? ' tucked' : ''}`} aria-label="Meta Rewind">
      <NavLink to="/" end title="Meta Rewind home"><Home size={18} /></NavLink>
      {has('facebook') && <NavLink to="/facebook" title="Facebook"><FacebookMark size={20} /></NavLink>}
      {(has('facebook') || has('messenger')) && <NavLink to="/messenger" title="Messenger"><MessengerMark size={20} /></NavLink>}
      {has('instagram') && <NavLink to="/instagram" title="Instagram"><InstagramMark size={20} /></NavLink>}
      <span className="dock-sep" />
      <NavLink to="/memories" title="On this day"><CalendarHeart size={18} /></NavLink>
      <NavLink to="/stats" title="Your chats in numbers"><BarChart3 size={18} /></NavLink>
      <NavLink to="/search" title="Search everything"><Search size={18} /></NavLink>
      <button className="dock-theme" onClick={toggleTheme} title={theme === 'dark' ? 'Light mode' : 'Dark mode'} aria-label={theme === 'dark' ? 'Light mode' : 'Dark mode'}>
        {theme === 'dark' ? <Sun size={18} /> : <Moon size={18} />}
      </button>
    </nav>
  );
}

/** True while you scroll down (so the dock gets out of the way), false once you scroll up,
 *  move the mouse to the bottom-left corner, or open another page. It follows what you do
 *  (wheel, swipe, keys) rather than scroll positions, because chats move their own scroll
 *  position when they load older messages. Scrolling inside an open chat, or the panel beside
 *  it (info, search, ask), leaves the dock where it is: there you scroll all the time, and the
 *  dock does not cover them. */
function useHideOnScroll(): boolean {
  const [hidden, setHidden] = useState(false);
  const { pathname } = useLocation();
  useEffect(() => setHidden(false), [pathname]);
  useEffect(() => {
    let touchY: number | null = null;
    const inChat = (t: EventTarget | null) => t instanceof Element && !!t.closest('.chat, .chat-info');
    const onWheel = (e: WheelEvent) => {
      if (inChat(e.target)) return;
      if (e.deltaY > 4) setHidden(true);
      else if (e.deltaY < -4) setHidden(false);
    };
    const onTouchStart = (e: TouchEvent) => {
      touchY = inChat(e.target) ? null : (e.touches[0]?.clientY ?? null);
    };
    const onTouchMove = (e: TouchEvent) => {
      const y = e.touches[0]?.clientY;
      if (touchY === null || y === undefined) return;
      if (touchY - y > 12) setHidden(true); // finger moved up: reading further down
      else if (y - touchY > 12) setHidden(false);
      else return;
      touchY = y;
    };
    const onKey = (e: KeyboardEvent) => {
      const t = e.target;
      if (t instanceof Element && t.closest('input, textarea, select, [contenteditable="true"]')) return;
      if (inChat(t)) return;
      if (['PageDown', 'ArrowDown', 'End', ' '].includes(e.key)) setHidden(true);
      else if (['PageUp', 'ArrowUp', 'Home'].includes(e.key)) setHidden(false);
    };
    const onMove = (e: PointerEvent) => {
      if (e.pointerType === 'mouse' && e.clientX < 360 && window.innerHeight - e.clientY < 90) setHidden(false);
    };
    const opts = { passive: true } as const;
    window.addEventListener('wheel', onWheel, opts);
    window.addEventListener('touchstart', onTouchStart, opts);
    window.addEventListener('touchmove', onTouchMove, opts);
    window.addEventListener('keydown', onKey);
    window.addEventListener('pointermove', onMove, opts);
    return () => {
      window.removeEventListener('wheel', onWheel);
      window.removeEventListener('touchstart', onTouchStart);
      window.removeEventListener('touchmove', onTouchMove);
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('pointermove', onMove);
    };
  }, []);
  return hidden;
}
