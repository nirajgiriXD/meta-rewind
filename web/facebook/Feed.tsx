import { Link } from 'react-router-dom';
import { CalendarHeart, FolderOpen, Image, Users } from 'lucide-react';
import type { FbProfile, Memory, Post } from '../../server/types.ts';
import { useApi } from '../api.ts';
import { Avatar } from '../components/Avatar.tsx';
import { MessengerMark } from '../components/Marks.tsx';
import { Spinner } from '../components/Spinner.tsx';
import { fullDate, yearsAgo } from '../util.ts';
import { PostCard } from './PostCard.tsx';
import { MediaThumb } from '../components/MediaThumb.tsx';

/** The home feed: your own posts, newest first, with memories on top. */
export default function Feed() {
  const { data: profile } = useApi<FbProfile>('/api/facebook/profile');
  const { data: posts } = useApi<Post[]>('/api/facebook/posts');
  const now = new Date();
  const { data: memories } = useApi<Memory[]>(`/api/memories?month=${now.getMonth() + 1}&day=${now.getDate()}`);
  if (!profile || !posts) return <Spinner />;
  const fbMem = (memories ?? []).filter((m) => m.kind === 'post' || m.kind === 'photo' || m.kind === 'friend' || m.kind === 'chat').slice(0, 4);
  return (
    <div className="fb-feed">
      <aside className="fb-side">
        <Link to="/facebook/profile"><Avatar name={profile.name} src={profile.avatar} size={36} /> {profile.name}</Link>
        <Link to="/facebook/friends"><span className="fb-side-ic"><Users size={20} /></span> Friends</Link>
        <Link to="/messenger"><MessengerMark size={36} /> Messenger</Link>
        <Link to="/facebook/photos"><span className="fb-side-ic"><Image size={20} /></span> Photos</Link>
        <Link to="/memories"><span className="fb-side-ic"><CalendarHeart size={20} /></span> Memories</Link>
        <Link to="/facebook/information"><span className="fb-side-ic"><FolderOpen size={20} /></span> Your information</Link>
      </aside>
      <main className="fb-feed-main">
        {!!fbMem.length && (
          <div className="fb-card fb-memories">
            <div className="fb-card-head"><h2><CalendarHeart size={20} /> On this day</h2><Link to="/memories">See all</Link></div>
            {fbMem.map((m, i) => (
              <Link key={i} to={m.link} className="fb-memory">
                <span className="fb-memory-year">{yearsAgo(m.year)}</span>
                <strong>{m.title}</strong>
                {m.text && <span className="muted">{m.text.slice(0, 120)}</span>}
                {!!m.media.length && <span className="fb-memory-pics">{m.media.slice(0, 3).map((x) => <MediaThumb key={x.url} media={x} />)}</span>}
              </Link>
            ))}
          </div>
        )}
        {posts.map((p) => <PostCard key={p.id} post={p} name={profile.name} avatar={profile.avatar} />)}
        <div className="fb-card fb-end">
          <strong>You're all caught up</strong>
          <span className="muted">{posts.length ? `Your oldest post in this export is from ${fullDate(posts[posts.length - 1].time ?? 0)}.` : 'This export has no posts.'}</span>
        </div>
      </main>
      <aside className="fb-side right" />
    </div>
  );
}
