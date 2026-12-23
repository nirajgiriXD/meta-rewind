import type { FbProfile, Post } from '../../server/types.ts';
import { useApi } from '../api.ts';
import { Waiting } from '../components/Spinner.tsx';
import { fullDate } from '../util.ts';
import { PostCard } from './PostCard.tsx';
import { FbSidebar } from './FbSidebar.tsx';

/** The home feed: your own posts, newest first. */
export default function Feed() {
  const { data: profile, error } = useApi<FbProfile>('/api/facebook/profile');
  const { data: posts, error: postsError } = useApi<Post[]>('/api/facebook/posts');
  if (!profile || !posts) return <Waiting error={error ?? postsError} />;
  return (
    <div className="fb-feed">
      <FbSidebar profile={profile} />
      <main className="fb-feed-main">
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
