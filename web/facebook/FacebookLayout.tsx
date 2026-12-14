import { useState } from 'react';
import { Link, NavLink, Outlet, useNavigate } from 'react-router-dom';
import { FolderOpen, Home, Image, Search, Users } from 'lucide-react';
import type { FbProfile } from '../../server/types.ts';
import { useApi } from '../api.ts';
import { Avatar } from '../components/Avatar.tsx';
import { FacebookMark, MessengerMark } from '../components/Marks.tsx';
import '../styles/facebook.css';

export default function FacebookLayout() {
  const { data: profile } = useApi<FbProfile>('/api/facebook/profile');
  const nav = useNavigate();
  const [q, setQ] = useState('');
  return (
    <div className="fb">
      <header className="fb-top">
        <div className="fb-top-left">
          <Link to="/facebook" className="fb-logo" title="Home"><FacebookMark size={40} /></Link>
          <form className="fb-search" onSubmit={(e) => { e.preventDefault(); if (q.trim()) nav(`/search?q=${encodeURIComponent(q.trim())}`); }}>
            <Search size={16} />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search your archive" />
          </form>
        </div>
        <nav className="fb-top-mid">
          <NavLink to="/facebook" end title="Home"><Home size={24} /></NavLink>
          <NavLink to="/facebook/friends" title="Friends"><Users size={24} /></NavLink>
          <NavLink to="/facebook/photos" title="Photos"><Image size={24} /></NavLink>
          <NavLink to="/facebook/information" title="Your information"><FolderOpen size={24} /></NavLink>
        </nav>
        <div className="fb-top-right">
          <Link to="/messenger" className="fb-round" title="Messenger"><MessengerMark size={22} /></Link>
          <Link to="/facebook/profile" className="fb-me" title="Your profile">
            <Avatar name={profile?.name ?? 'You'} src={profile?.avatar} size={36} />
          </Link>
        </div>
      </header>
      <Outlet />
    </div>
  );
}
