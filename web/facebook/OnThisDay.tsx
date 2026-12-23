import { Link, useSearchParams } from 'react-router-dom';
import { CalendarClock, ChevronLeft, ChevronRight } from 'lucide-react';
import type { FbProfile, Memory } from '../../server/types.ts';
import { useApi } from '../api.ts';
import { Avatar, GroupAvatar } from '../components/Avatar.tsx';
import { MediaThumb } from '../components/MediaThumb.tsx';
import { Waiting } from '../components/Spinner.tsx';
import { useIsMe } from '../owner.tsx';
import { plural, time, yearsAgo } from '../util.ts';
import { FbSidebar } from './FbSidebar.tsx';

// Facebook's "On this day": what happened on Facebook on this date in past years.
// Chats count too, since Facebook chats are Messenger chats.
const FACEBOOK: Memory['kind'][] = ['post', 'photo', 'friend', 'chat'];

const memories = (n: number) => (n === 1 ? '1 memory' : `${n.toLocaleString()} memories`);
const isoDay = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

export default function OnThisDay() {
  const { data: profile, error } = useApi<FbProfile>('/api/facebook/profile');
  // The chosen day lives in the address (?day=2026-12-14), so back/forward and reloads keep it.
  const [params, setParams] = useSearchParams();
  const picked = params.get('day');
  const date = picked && !Number.isNaN(Date.parse(`${picked}T12:00:00`)) ? new Date(`${picked}T12:00:00`) : new Date();
  const today = isoDay(new Date());
  const { data, error: dayError } = useApi<Memory[]>(`/api/memories?month=${date.getMonth() + 1}&day=${date.getDate()}`);
  const go = (d: Date) => setParams(isoDay(d) === today ? {} : { day: isoDay(d) }, { replace: true });
  const shift = (n: number) => go(new Date(date.getFullYear(), date.getMonth(), date.getDate() + n));

  if (!profile) return <Waiting error={error} />;
  const items = (data ?? []).filter((m) => FACEBOOK.includes(m.kind) && (m.kind !== 'chat' || m.app !== 'instagram'));
  const years = [...new Set(items.map((m) => m.year))].sort((a, b) => b - a);

  return (
    <div className="fb-feed">
      <FbSidebar profile={profile} />
      <main className="fb-feed-main">
        <div className="fb-card fb-otd-head">
          <h2><CalendarClock size={22} /> On this day</h2>
          <div className="fb-otd-date">
            <button onClick={() => shift(-1)} title="Previous day" aria-label="Previous day"><ChevronLeft size={20} /></button>
            <strong>{date.toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' })}</strong>
            <button onClick={() => shift(1)} title="Next day" aria-label="Next day"><ChevronRight size={20} /></button>
          </div>
          <p className="muted">
            {!data ? (dayError ? 'Could not look back.' : 'Looking back…') : items.length ? `${memories(items.length)} from ${plural(years.length, 'year')}` : 'Nothing happened on Facebook on this day in past years.'}
            {isoDay(date) !== today && <> · <button className="fb-otd-today" onClick={() => go(new Date())}>Back to today</button></>}
          </p>
        </div>
        {!data && <Waiting error={dayError} />}
        {years.map((y) => (
          <section key={y} className="fb-card fb-otd-year">
            <h3><span>{yearsAgo(y)}</span> {y}</h3>
            {items.filter((m) => m.year === y).map((m, i) => <MemoryItem key={`${m.link}-${i}`} m={m} />)}
          </section>
        ))}
      </main>
      <aside className="fb-side right" />
    </div>
  );
}

function MemoryItem({ m }: { m: Memory }) {
  const isMe = useIsMe();
  const pic =
    m.kind === 'friend' ? <Avatar name={m.who ?? m.title} size={44} />
    : m.kind === 'chat' ? (m.photo ? <Avatar name={m.who ?? m.title} src={m.photo} size={44} /> : (m.people?.filter((p) => !isMe(p)).length ?? 0) > 1 ? <GroupAvatar names={m.people!.filter((p) => !isMe(p))} size={44} /> : <Avatar name={m.who ?? m.title} size={44} />)
    : null;
  return (
    <Link to={m.link} className={`fb-otd-item fb-otd-${m.kind}`}>
      {pic}
      <div className="fb-otd-body">
        <strong>{m.title}</strong>
        <small className="muted">{time(m.time)}{m.kind === 'chat' && m.count ? ` · ${plural(m.count, 'message')}` : ''}</small>
        {m.text && <span className="fb-otd-text">{m.text.slice(0, 280)}</span>}
        {!!m.media.length && (
          <span className={`fb-otd-pics n${Math.min(m.media.length, 3)}`}>
            {m.media.slice(0, 3).map((x) => <MediaThumb key={x.url} media={x} size={320} />)}
          </span>
        )}
      </div>
    </Link>
  );
}
