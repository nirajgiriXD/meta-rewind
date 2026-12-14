import { NavLink } from 'react-router-dom';
import { BarChart3, CalendarHeart, Home, Search } from 'lucide-react';
import { FacebookMark, InstagramMark, MessengerMark } from './Marks.tsx';
import { useOverview } from '../owner.tsx';

/** Small floating switcher, present on every screen, to hop between the three apps. */
export function RewindDock() {
  const o = useOverview();
  const has = (p: string) => o.sources.some((s) => s.platform === p);
  return (
    <nav className="dock" aria-label="Meta Rewind">
      <NavLink to="/" end title="Meta Rewind home"><Home size={18} /></NavLink>
      {has('facebook') && <NavLink to="/facebook" title="Facebook"><FacebookMark size={20} /></NavLink>}
      {(has('facebook') || has('messenger')) && <NavLink to="/messenger" title="Messenger"><MessengerMark size={20} /></NavLink>}
      {has('instagram') && <NavLink to="/instagram" title="Instagram"><InstagramMark size={20} /></NavLink>}
      <span className="dock-sep" />
      <NavLink to="/memories" title="On this day"><CalendarHeart size={18} /></NavLink>
      <NavLink to="/stats" title="Your chats in numbers"><BarChart3 size={18} /></NavLink>
      <NavLink to="/search" title="Search everything"><Search size={18} /></NavLink>
    </nav>
  );
}
