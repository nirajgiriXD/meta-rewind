import { useEffect, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { CalendarHeart, ChevronLeft, ChevronRight, Image, MessageCircle, UserPlus } from 'lucide-react';
import type { Memory } from '../../server/types.ts';
import { useApi } from '../api.ts';
import { Empty, Spinner } from '../components/Spinner.tsx';
import { InstagramMark } from '../components/Marks.tsx';
import { time, yearsAgo } from '../util.ts';
import '../styles/pages.css';

const ICON: Record<Memory['kind'], React.ReactNode> = {
  post: <Image size={16} />, photo: <Image size={16} />, story: <InstagramMark size={16} />, 'ig-post': <InstagramMark size={16} />,
  friend: <UserPlus size={16} />, follower: <UserPlus size={16} />, chat: <MessageCircle size={16} />,
};

export default function Memories() {
  const [date, setDate] = useState(() => new Date());
  const month = date.getMonth() + 1;
  const day = date.getDate();
  const { data, loading } = useApi<Memory[]>(`/api/memories?month=${month}&day=${day}`);
  const { hash } = useLocation();
  useEffect(() => {
    if (hash && data) document.getElementById(hash.slice(1))?.scrollIntoView({ behavior: 'smooth' });
  }, [hash, data]);
  const shift = (d: number) => setDate((x) => new Date(x.getFullYear(), x.getMonth(), x.getDate() + d));
  const years = [...new Set((data ?? []).map((m) => m.year))];
  const label = date.toLocaleDateString(undefined, { month: 'long', day: 'numeric' });

  return (
    <div className="page">
      <header className="page-hero mem">
        <h1><CalendarHeart size={28} /> On this day</h1>
        <div className="mem-date">
          <button onClick={() => shift(-1)} title="Previous day"><ChevronLeft /></button>
          <input
            type="date"
            value={`${date.getFullYear()}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`}
            onChange={(e) => e.target.value && setDate(new Date(`${e.target.value}T12:00:00`))}
          />
          <button onClick={() => shift(1)} title="Next day"><ChevronRight /></button>
        </div>
        <p>Everything that happened on {label}, in every year.</p>
      </header>
      {loading && <Spinner />}
      {data && !data.length && <Empty title={`No memories on ${label}`}>Try another day.</Empty>}
      {years.map((y) => (
        <section key={y} id={`y${y}`} className="mem-year">
          <h2>{yearsAgo(y)} <span className="muted">· {label}, {y}</span></h2>
          <div className="mem-list">
            {data!.filter((m) => m.year === y).map((m, i) => (
              <Link key={i} to={m.link} className={`mem-card kind-${m.kind}`}>
                <span className="mem-kind">{ICON[m.kind]} {time(m.time)}</span>
                <strong>{m.title}</strong>
                {m.text && <p>{m.text.slice(0, 220)}</p>}
                {!!m.media.length && (
                  <span className={`mem-pics n${Math.min(m.media.length, 4)}`}>
                    {m.media.slice(0, 4).map((x) => (x.kind === 'video' ? <video key={x.url} src={x.url} preload="metadata" muted /> : <img key={x.url} src={x.url} loading="lazy" alt="" />))}
                  </span>
                )}
              </Link>
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}
