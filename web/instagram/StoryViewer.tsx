import { useEffect, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { Pause, Play, Volume2, VolumeX, X } from 'lucide-react';
import type { IgProfile, Story } from '../../server/types.ts';
import { useApi } from '../api.ts';
import { Avatar } from '../components/Avatar.tsx';
import { Waiting } from '../components/Spinner.tsx';
import { fullDate, relativeAgo } from '../util.ts';

const IMAGE_MS = 5000;

export default function StoryViewer() {
  const { storyId } = useParams();
  const nav = useNavigate();
  const { data: stories, error } = useApi<Story[]>('/api/instagram/stories');
  const { data: p, error: profileError } = useApi<IgProfile>('/api/instagram/profile');
  const [progress, setProgress] = useState(0);
  const [paused, setPaused] = useState(false);
  const [muted, setMuted] = useState(true);
  const video = useRef<HTMLVideoElement>(null);
  const elapsed = useRef({ id: '', ms: 0 }); // how long the photo on screen has been shown

  const idx = stories?.findIndex((s) => s.id === storyId) ?? -1;
  const story = stories?.[idx];
  // Stories from the same day play as one group, like on the app.
  const day = story?.time ? new Date(story.time).toDateString() : '';
  const group = stories?.filter((s) => (s.time ? new Date(s.time).toDateString() : '') === day) ?? [];
  const pos = group.findIndex((s) => s.id === storyId);

  const go = (d: number) => {
    const n = stories?.[idx + d];
    if (n) nav(`/instagram/stories/${n.id}`, { replace: true });
    else nav('/instagram');
  };

  useEffect(() => setProgress(0), [storyId]);
  useEffect(() => {
    if (!story || story.media.kind === 'video' || paused) return;
    // Go on after a pause, but start a new story from the beginning.
    if (elapsed.current.id !== story.id) elapsed.current = { id: story.id, ms: 0 };
    const start = Date.now() - elapsed.current.ms;
    const t = setInterval(() => {
      elapsed.current.ms = Date.now() - start;
      const v = elapsed.current.ms / IMAGE_MS;
      if (v >= 1) go(1);
      else setProgress(v);
    }, 50);
    return () => clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [story, paused]);
  useEffect(() => {
    const v = video.current;
    if (!v) return;
    if (paused) v.pause();
    else v.play().catch(() => {});
  }, [paused, storyId]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') nav('/instagram');
      if (e.key === 'ArrowRight') go(1);
      if (e.key === 'ArrowLeft') go(-1);
      if (e.key === ' ') setPaused((x) => !x);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  if (!stories || !p) return <div className="story-bg"><Waiting error={error ?? profileError} /></div>;
  if (!story) return <div className="story-bg"><p>Story not found.</p></div>;

  return (
    <div className="story-bg">
      <span className="story-brand">Instagram</span>
      <button className="story-close" onClick={() => nav('/instagram')}><X size={28} /></button>
      <div className="story">
        <div className="story-bars">
          {group.map((s, i) => (
            <span key={s.id}><i style={{ width: `${i < pos ? 100 : i === pos ? progress * 100 : 0}%` }} /></span>
          ))}
        </div>
        <header className="story-head">
          <Avatar name={p.name} src={p.avatar} size={32} />
          <strong>{p.username}</strong>
          <small>{story.time ? `${relativeAgo(story.time)} · ${fullDate(story.time)}` : ''}</small>
          <span className="story-ctrls">
            <button onClick={() => setPaused(!paused)}>{paused ? <Play size={18} /> : <Pause size={18} />}</button>
            {story.media.kind === 'video' && <button onClick={() => setMuted(!muted)}>{muted ? <VolumeX size={18} /> : <Volume2 size={18} />}</button>}
          </span>
        </header>
        {story.media.kind === 'video' ? (
          <video
            ref={video}
            key={story.id}
            src={story.media.url}
            autoPlay
            muted={muted}
            playsInline
            onTimeUpdate={(e) => setProgress(e.currentTarget.currentTime / (e.currentTarget.duration || 1))}
            onEnded={() => go(1)}
          />
        ) : (
          <img key={story.id} src={story.media.url} alt="" />
        )}
        {story.caption && <div className="story-caption">{story.caption}</div>}
        <button className="story-tap left" onClick={() => go(-1)} aria-label="Previous" />
        <button className="story-tap right" onClick={() => go(1)} aria-label="Next" />
      </div>
    </div>
  );
}
