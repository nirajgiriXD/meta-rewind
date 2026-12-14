import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ChevronLeft, ChevronRight, Copy, Film, Grid3x3, X } from 'lucide-react';
import type { IgProfile as Profile, Post, Story } from '../../server/types.ts';
import { useApi } from '../api.ts';
import { Avatar } from '../components/Avatar.tsx';
import { Empty, Spinner } from '../components/Spinner.tsx';
import { fullDate, monthYear, relativeAgo } from '../util.ts';

function PostModal({ post, posts, profile }: { post: Post; posts: Post[]; profile: Profile }) {
  const nav = useNavigate();
  const [i, setI] = useState(0);
  const idx = posts.findIndex((p) => p.id === post.id);
  const prev = posts[idx - 1];
  const next = posts[idx + 1];
  useEffect(() => setI(0), [post.id]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') nav('/instagram');
      if (e.key === 'ArrowLeft') i > 0 ? setI(i - 1) : prev && nav(`/instagram/p/${prev.id}`);
      if (e.key === 'ArrowRight') i < post.media.length - 1 ? setI(i + 1) : next && nav(`/instagram/p/${next.id}`);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [i, post, prev, next, nav]);
  const m = post.media[i];
  return (
    <div className="ig-modal" onClick={() => nav('/instagram')}>
      <button className="ig-modal-x"><X size={28} /></button>
      {prev && <button className="ig-modal-step left" onClick={(e) => { e.stopPropagation(); nav(`/instagram/p/${prev.id}`); }}><ChevronLeft /></button>}
      <div className="ig-modal-box" onClick={(e) => e.stopPropagation()}>
        <div className="ig-modal-media">
          {m.kind === 'video' ? <video key={m.url} src={m.url} controls autoPlay /> : <img key={m.url} src={m.url} alt="" />}
          {i > 0 && <button className="ig-car left" onClick={() => setI(i - 1)}><ChevronLeft size={18} /></button>}
          {i < post.media.length - 1 && <button className="ig-car right" onClick={() => setI(i + 1)}><ChevronRight size={18} /></button>}
          {post.media.length > 1 && <div className="ig-dots">{post.media.map((_, j) => <span key={j} className={j === i ? 'on' : ''} />)}</div>}
        </div>
        <aside className="ig-modal-side">
          <header><Avatar name={profile.name} src={profile.avatar} size={32} ring="seen" /> <strong>{profile.username}</strong></header>
          <div className="ig-modal-caption">
            {post.text && (
              <p><Avatar name={profile.name} src={profile.avatar} size={32} /> <span><strong>{profile.username}</strong> {post.text}<br /><small className="muted">{post.time ? relativeAgo(post.time) : ''}</small></span></p>
            )}
            {post.fields.filter((f) => f.value).map((f, j) => <p key={j} className="muted small">{f.label}: {f.value}</p>)}
          </div>
          <footer><small className="muted upper">{post.time ? fullDate(post.time) : ''}</small></footer>
        </aside>
      </div>
      {next && <button className="ig-modal-step right" onClick={(e) => { e.stopPropagation(); nav(`/instagram/p/${next.id}`); }}><ChevronRight /></button>}
    </div>
  );
}

export default function IgProfile() {
  const { postId } = useParams();
  const { data: p } = useApi<Profile>('/api/instagram/profile');
  const { data: posts } = useApi<Post[]>('/api/instagram/posts');
  const { data: stories } = useApi<Story[]>('/api/instagram/stories');
  const [tab, setTab] = useState<'posts' | 'stories'>('posts');
  if (!p || !posts || !stories) return <Spinner />;

  // Story "highlights": one bubble per month you posted stories.
  const months = new Map<string, Story[]>();
  for (const s of stories) {
    const k = s.time ? monthYear(s.time) : 'Stories';
    months.set(k, [...(months.get(k) ?? []), s]);
  }
  const open = posts.find((x) => x.id === postId);

  return (
    <div className="ig-profile">
      <header className="ig-head">
        <Link to={stories.length ? `/instagram/stories/${stories[stories.length - 1].id}` : '/instagram'} className="ig-head-pic">
          <Avatar name={p.name} src={p.avatar} size={150} ring={stories.length ? 'story' : undefined} />
        </Link>
        <section>
          <div className="ig-head-row">
            <h1>{p.username}</h1>
            <Link to="/instagram/activity" className="ig-btn">View archive</Link>
          </div>
          <ul className="ig-counts">
            <li><strong>{p.postCount}</strong> posts</li>
            <li><Link to="/instagram/followers"><strong>{p.followerCount}</strong> followers</Link></li>
            <li><Link to="/instagram/followers?tab=following"><strong>{p.followingCount}</strong> following</Link></li>
          </ul>
          <strong>{p.name}</strong>
          {p.bio && <p>{p.bio}</p>}
          {p.website && <a href={p.website} target="_blank" rel="noreferrer">{p.website}</a>}
        </section>
      </header>

      {!!months.size && (
        <div className="ig-highlights">
          {[...months].reverse().map(([label, list]) => (
            <Link key={label} to={`/instagram/stories/${list[0].id}`} className="ig-hl">
              <span className="ig-hl-ring">
                {list[0].media.kind === 'video' ? <video src={list[0].media.url} preload="metadata" muted /> : <img src={list[0].media.url} alt="" />}
              </span>
              <small>{label}</small>
            </Link>
          ))}
        </div>
      )}

      <nav className="ig-tabs">
        <button className={tab === 'posts' ? 'on' : ''} onClick={() => setTab('posts')}><Grid3x3 size={12} /> POSTS</button>
        <button className={tab === 'stories' ? 'on' : ''} onClick={() => setTab('stories')}><Film size={12} /> STORIES</button>
      </nav>

      {tab === 'posts' ? (
        <div className="ig-grid">
          {posts.map((post) => (
            <Link key={post.id} to={`/instagram/p/${post.id}`} className="ig-tile">
              {post.media[0].kind === 'video' ? <video src={post.media[0].url} preload="metadata" muted /> : <img src={post.media[0].url} loading="lazy" alt="" />}
              {post.media.length > 1 && <Copy size={18} className="ig-tile-multi" />}
              {post.media[0].kind === 'video' && <Film size={18} className="ig-tile-multi" />}
            </Link>
          ))}
          {!posts.length && <Empty title="No posts yet" />}
        </div>
      ) : (
        <div className="ig-grid tall">
          {[...stories].reverse().map((s) => (
            <Link key={s.id} to={`/instagram/stories/${s.id}`} className="ig-tile">
              {s.media.kind === 'video' ? <video src={s.media.url} preload="metadata" muted /> : <img src={s.media.url} loading="lazy" alt="" />}
              <span className="ig-tile-date">{s.time ? fullDate(s.time) : ''}</span>
            </Link>
          ))}
          {!stories.length && <Empty title="No stories in this export" />}
        </div>
      )}
      {open && <PostModal post={open} posts={posts} profile={p} />}
    </div>
  );
}
