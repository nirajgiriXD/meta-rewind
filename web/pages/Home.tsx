import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowRight, CalendarHeart, FolderOpen, Search } from 'lucide-react';
import type { Memory } from '../../server/types.ts';
import { useApi } from '../api.ts';
import { useOverview } from '../owner.tsx';
import { FacebookMark, InstagramMark, MessengerMark } from '../components/Marks.tsx';
import { plural, thumb, yearsAgo } from '../util.ts';
import '../styles/home.css';

export default function Home() {
  const o = useOverview();
  const nav = useNavigate();
  const [q, setQ] = useState('');
  const now = new Date();
  const { data: memories } = useApi<Memory[]>(`/api/memories?month=${now.getMonth() + 1}&day=${now.getDate()}`);
  const { facebook, messenger, instagram } = o.stats;
  const has = (p: string) => o.sources.some((s) => s.platform === p);
  const years = [...new Set((memories ?? []).map((m) => m.year))];

  return (
    <div className="home">
      <header className="home-hero">
        <div className="home-badge">⏪ Meta Rewind</div>
        <h1>Welcome back, {o.owner.displayName.split(' ')[0]}.</h1>
        <p className="home-tagline">Revisit every connection, conversation, and memory.</p>
        <form
          className="home-search"
          onSubmit={(e) => {
            e.preventDefault();
            if (q.trim()) nav(`/search?q=${encodeURIComponent(q.trim())}`);
          }}
        >
          <Search size={18} />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search every message you ever sent or received…" />
        </form>
      </header>

      {!o.sources.length && (
        <section className="home-empty">
          <FolderOpen size={40} />
          <h2>No exports found yet</h2>
          <p>
            Put your downloaded folders inside <code>data/</code> in this project. Name each folder so it contains
            <code>facebook</code>, <code>messenger</code> or <code>instagram</code>, then restart the app.
          </p>
        </section>
      )}

      <section className="home-apps">
        {has('facebook') && facebook && (
          <Link to="/facebook" className="app-card app-fb">
            <FacebookMark size={44} />
            <h2>Facebook</h2>
            <ul>
              <li>{plural(facebook.friends, 'friend')}</li>
              <li>{plural(facebook.posts, 'post')} · {plural(facebook.photos, 'photo')}</li>
            </ul>
            <span className="app-go">Open <ArrowRight size={16} /></span>
          </Link>
        )}
        {messenger && (
          <Link to="/messenger" className="app-card app-ms">
            <MessengerMark size={44} />
            <h2>Messenger</h2>
            <ul>
              <li>{plural(messenger.threads, 'chat')}</li>
              <li>{plural(messenger.messages, 'message')}</li>
            </ul>
            <span className="app-go">Open <ArrowRight size={16} /></span>
          </Link>
        )}
        {has('instagram') && instagram && (
          <Link to="/instagram" className="app-card app-ig">
            <InstagramMark size={44} />
            <h2>Instagram</h2>
            <ul>
              <li>{plural(instagram.posts, 'post')} · {plural(instagram.stories, 'story', )}</li>
              <li>{plural(instagram.followers, 'follower')} · {instagram.following.toLocaleString()} following</li>
              <li>{plural(instagram.messages, 'message')}</li>
            </ul>
            <span className="app-go">Open <ArrowRight size={16} /></span>
          </Link>
        )}
      </section>

      {!!memories?.length && (
        <section className="home-memories">
          <div className="home-section-head">
            <h2><CalendarHeart size={20} /> On this day</h2>
            <Link to="/memories">See all</Link>
          </div>
          <div className="home-mem-row">
            {years.slice(0, 6).map((y) => {
              const ms = memories.filter((m) => m.year === y);
              const pic = ms.flatMap((m) => m.media).find((m) => m.kind === 'image');
              return (
                <Link key={y} to={`/memories#y${y}`} className="mem-tile" style={pic ? { backgroundImage: `url("${thumb(pic.url, 640)}")` } : undefined}>
                  <span className="mem-tile-year">{yearsAgo(y)}</span>
                  <span className="mem-tile-sub">{plural(ms.length, 'memory').replace('memorys', 'memories')}</span>
                </Link>
              );
            })}
          </div>
        </section>
      )}

      <footer className="home-foot">
        Your data stays on this computer. Exports found: {o.sources.map((s) => `${s.platform} (${s.format.toUpperCase()})`).join(' · ') || 'none'}.
      </footer>
    </div>
  );
}
