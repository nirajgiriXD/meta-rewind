import { NavLink } from 'react-router-dom';
import { CalendarClock, CalendarHeart, FolderOpen, Image, Users } from 'lucide-react';
import type { FbProfile } from '../../server/types.ts';
import { Avatar } from '../components/Avatar.tsx';
import { MessengerMark } from '../components/Marks.tsx';

/** The left column of the Facebook home and "On this day" pages. */
export function FbSidebar({ profile }: { profile: FbProfile }) {
  return (
    <aside className="fb-side">
      <NavLink to="/facebook/profile"><Avatar name={profile.name} src={profile.avatar} size={36} /> {profile.name}</NavLink>
      <NavLink to="/facebook/friends"><span className="fb-side-ic"><Users size={20} /></span> Friends</NavLink>
      <NavLink to="/messenger"><MessengerMark size={36} /> Messenger</NavLink>
      <NavLink to="/facebook/photos"><span className="fb-side-ic"><Image size={20} /></span> Photos</NavLink>
      <NavLink to="/facebook/memories"><span className="fb-side-ic"><CalendarClock size={20} /></span> On this day</NavLink>
      <NavLink to="/memories"><span className="fb-side-ic"><CalendarHeart size={20} /></span> Memories</NavLink>
      <NavLink to="/facebook/information"><span className="fb-side-ic"><FolderOpen size={20} /></span> Your information</NavLink>
    </aside>
  );
}
