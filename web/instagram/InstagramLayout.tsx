import { NavLink, Outlet } from 'react-router-dom';
import { FolderOpen, Home, MessageCircle, Search, Users } from 'lucide-react';
import type { IgProfile } from '../../server/types.ts';
import { useApi } from '../api.ts';
import { Avatar } from '../components/Avatar.tsx';
import { InstagramMark } from '../components/Marks.tsx';
import '../styles/instagram.css';

export default function InstagramLayout() {
  const { data: p } = useApi<IgProfile>('/api/instagram/profile');
  return (
    <div className="ig">
      <nav className="ig-nav">
        <NavLink to="/instagram" end className="ig-wordmark"><span className="ig-word">Instagram</span><span className="ig-glyph"><InstagramMark size={26} /></span></NavLink>
        <NavLink to="/instagram" end><Home size={24} /><span>Home</span></NavLink>
        <NavLink to="/search"><Search size={24} /><span>Search</span></NavLink>
        <NavLink to="/instagram/direct"><MessageCircle size={24} /><span>Messages</span></NavLink>
        <NavLink to="/instagram/followers"><Users size={24} /><span>Followers</span></NavLink>
        <NavLink to="/instagram/activity"><FolderOpen size={24} /><span>Your activity</span></NavLink>
        <NavLink to="/instagram" end className="ig-nav-me"><Avatar name={p?.name ?? 'You'} src={p?.avatar} size={26} /><span>Profile</span></NavLink>
      </nav>
      <main className="ig-main">
        <Outlet />
      </main>
    </div>
  );
}
