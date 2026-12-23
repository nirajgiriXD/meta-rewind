import { Link, NavLink } from 'react-router-dom';
import { Briefcase, Clock, GraduationCap, Heart, Home, MapPin } from 'lucide-react';
import type { Album, FbFriends, FbProfile, Post } from '../../server/types.ts';
import { useApi } from '../api.ts';
import { Avatar } from '../components/Avatar.tsx';
import { Empty, Waiting } from '../components/Spinner.tsx';
import { plural } from '../util.ts';
import { PostCard } from './PostCard.tsx';
import { MediaThumb } from '../components/MediaThumb.tsx';

const ICONS: Record<string, React.ReactNode> = {
  work: <Briefcase size={20} />, school: <GraduationCap size={20} />, home: <Home size={20} />,
  place: <MapPin size={20} />, heart: <Heart size={20} />, clock: <Clock size={20} />,
};

export function Intro({ profile }: { profile: FbProfile }) {
  return (
    <div className="fb-card">
      <h2>Intro</h2>
      <ul className="fb-intro">
        {profile.intro.map((x, i) => <li key={i}>{ICONS[x.icon]} <span>{x.text}</span></li>)}
      </ul>
      <Link to="/facebook/about" className="fb-btn wide">See all details</Link>
    </div>
  );
}

export default function Profile({ tab, children }: { tab: 'posts' | 'about' | 'friends' | 'photos'; children?: React.ReactNode }) {
  const { data: profile, error } = useApi<FbProfile>('/api/facebook/profile');
  const { data: posts, error: postsError } = useApi<Post[]>(tab === 'posts' ? '/api/facebook/posts' : null);
  const { data: albums } = useApi<Album[]>(tab === 'posts' ? '/api/facebook/albums' : null);
  const { data: friends } = useApi<FbFriends>(tab === 'posts' ? '/api/facebook/friends' : null);
  if (!profile) return <Waiting error={error} />;
  const photos = (albums ?? []).flatMap((a) => a.photos).slice(0, 9);

  return (
    <div className="fb-profile">
      <div className="fb-profile-top">
        <div className="fb-cover" style={profile.cover ? { backgroundImage: `url("${profile.cover}")` } : undefined} />
        <div className="fb-profile-id">
          <span className="fb-profile-pic"><Avatar name={profile.name} src={profile.avatar} size={168} /></span>
          <div>
            <h1>{profile.name}</h1>
            <Link to="/facebook/friends" className="muted strong">{plural(profile.friendCount, 'friend')}</Link>
          </div>
        </div>
        <nav className="fb-tabs">
          <NavLink to="/facebook/profile">Posts</NavLink>
          <NavLink to="/facebook/about">About</NavLink>
          <NavLink to="/facebook/friends">Friends</NavLink>
          <NavLink to="/facebook/photos">Photos</NavLink>
          <NavLink to="/facebook/information">Your information</NavLink>
        </nav>
      </div>

      {tab === 'posts' ? (
        <div className="fb-profile-body">
          <div className="fb-col-left">
            <Intro profile={profile} />
            <div className="fb-card">
              <div className="fb-card-head"><h2>Photos</h2><Link to="/facebook/photos">See all photos</Link></div>
              <div className="fb-mini-grid">
                {photos.map((p) => <Link key={p.media.url} to="/facebook/photos"><MediaThumb media={p.media} /></Link>)}
              </div>
            </div>
            <div className="fb-card">
              <div className="fb-card-head"><h2>Friends</h2><Link to="/facebook/friends">See all friends</Link></div>
              <p className="muted">{plural(friends?.friends.length ?? 0, 'friend')}</p>
              <div className="fb-mini-grid friends">
                {(friends?.friends ?? []).slice(0, 9).map((f) => (
                  <span key={f.name}><Avatar name={f.name} size={96} /><small>{f.name}</small></span>
                ))}
              </div>
            </div>
          </div>
          <div className="fb-col-right">
            {!posts && <Waiting error={postsError} />}
            {posts?.map((p) => <PostCard key={p.id} post={p} name={profile.name} avatar={profile.avatar} />)}
            {posts && !posts.length && <Empty title="No posts in this export" />}
          </div>
        </div>
      ) : (
        <div className="fb-profile-body single">{children}</div>
      )}
    </div>
  );
}
