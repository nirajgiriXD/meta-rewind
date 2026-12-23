import { useEffect, useRef } from 'react';
import { Link, useLocation, useSearchParams } from 'react-router-dom';
import { CalendarDays, CalendarHeart, ChevronLeft, ChevronRight, Image, UserPlus } from 'lucide-react';
import type { Memory } from '../../server/types.ts';
import { useApi } from '../api.ts';
import { Avatar, GroupAvatar } from '../components/Avatar.tsx';
import { Empty, Waiting } from '../components/Spinner.tsx';
import { FacebookMark, InstagramMark, MessengerMark } from '../components/Marks.tsx';
import { useIsMe } from '../owner.tsx';
import { plural, thumb, time, yearsAgo } from '../util.ts';
import '../styles/pages.css';
import { MediaThumb } from '../components/MediaThumb.tsx';

const HIGHLIGHT: Memory['kind'][] = ['post', 'photo', 'ig-post', 'story'];
const PEOPLE: Memory['kind'][] = ['friend', 'follower'];

const memories = (n: number) => (n === 1 ? '1 memory' : `${n.toLocaleString()} memories`);
const isoDay = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

export default function Memories() {
  // The chosen day lives in the address (?day=2026-12-14), so back/forward and reloads keep it.
  const [params, setParams] = useSearchParams();
  const picked = params.get('day');
  const date = picked && !Number.isNaN(Date.parse(`${picked}T12:00:00`)) ? new Date(`${picked}T12:00:00`) : new Date();
  const today = isoDay(new Date());
  const isToday = isoDay(date) === today;
  const month = date.getMonth() + 1;
  const day = date.getDate();
  const { data, error } = useApi<Memory[]>(`/api/memories?month=${month}&day=${day}`);
  const { hash } = useLocation();
  const picker = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (hash && data) document.getElementById(hash.slice(1))?.scrollIntoView({ behavior: 'smooth' });
  }, [hash, data]);

  const go = (d: Date) => setParams(isoDay(d) === today ? {} : { day: isoDay(d) }, { replace: true });
  const shift = (n: number) => go(new Date(date.getFullYear(), date.getMonth(), date.getDate() + n));
  const years = [...new Set((data ?? []).map((m) => m.year))];

  return (
    <div className="page mem-page">
      <header className="mem-hero">
        <span className="mem-hero-label"><CalendarHeart size={18} /> On this day</span>
        <div className="mem-hero-date">
          <button onClick={() => shift(-1)} title="Previous day"><ChevronLeft size={22} /></button>
          <h1>{date.toLocaleDateString(undefined, { month: 'long', day: 'numeric' })}</h1>
          <button onClick={() => shift(1)} title="Next day"><ChevronRight size={22} /></button>
        </div>
        <div className="mem-hero-tools">
          <button onClick={() => picker.current?.showPicker?.()} title="Pick a day">
            <CalendarDays size={16} /> Pick a day
          </button>
          {!isToday && <button onClick={() => go(new Date())}>Back to today</button>}
          <input
            ref={picker}
            className="mem-picker"
            type="date"
            tabIndex={-1}
            aria-hidden
            value={isoDay(date)}
            onChange={(e) => e.target.value && go(new Date(`${e.target.value}T12:00:00`))}
          />
        </div>
        {data && !!data.length && (
          <>
            <p className="mem-summary">{memories(data.length)} across {plural(years.length, 'year')}</p>
            {years.length > 1 && (
              <nav className="mem-years">
                {years.map((y) => (
                  <button key={y} onClick={() => document.getElementById(`y${y}`)?.scrollIntoView({ behavior: 'smooth' })}>
                    {yearsAgo(y)}
                  </button>
                ))}
              </nav>
            )}
          </>
        )}
      </header>

      {!data && <Waiting error={error} />}
      {data && !data.length && (
        <Empty title="Nothing on this day">No posts, photos, friends or chats on {date.toLocaleDateString(undefined, { month: 'long', day: 'numeric' })}. Try another day.</Empty>
      )}
      {years.map((y) => (
        <YearSection key={y} year={y} month={month} day={day} items={data!.filter((m) => m.year === y)} />
      ))}
    </div>
  );
}

function YearSection({ year, month, day, items }: { year: number; month: number; day: number; items: Memory[] }) {
  const highlights = items.filter((m) => HIGHLIGHT.includes(m.kind));
  const people = items.filter((m) => PEOPLE.includes(m.kind));
  const chats = items.filter((m) => m.kind === 'chat');
  const when = new Date(year, month - 1, day).toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' });

  return (
    <section id={`y${year}`} className="mem-year">
      <header className="mem-year-head">
        <span className="mem-year-pill">{yearsAgo(year)}</span>
        <span className="mem-year-date">{when}</span>
        <span className="mem-year-count">{memories(items.length)}</span>
      </header>

      {!!highlights.length && (
        <div className="mem-highlights">
          {highlights.map((m, i) => <HighlightCard key={i} m={m} />)}
        </div>
      )}

      {!!people.length && (
        <div className="mem-people">
          {people.map((m, i) => (
            <Link key={i} to={m.link} className="mem-person">
              <Avatar name={m.who ?? '?'} size={36} />
              <span>
                <span className="mem-person-text">
                  {m.kind === 'friend' ? <>You became friends with <b>{m.who}</b></> : <><b>{m.who}</b> started following you</>}
                </span>
                <span className="mem-meta">
                  {m.kind === 'friend' ? <FacebookMark size={12} /> : <InstagramMark size={12} />}
                  <UserPlus size={12} /> {time(m.time)}
                </span>
              </span>
            </Link>
          ))}
        </div>
      )}

      {!!chats.length && (
        <div className="mem-chats">
          <h3>Conversations</h3>
          {chats.map((m, i) => <ChatRow key={i} m={m} />)}
        </div>
      )}
    </section>
  );
}

function HighlightCard({ m }: { m: Memory }) {
  const pics = m.media.slice(0, 4);
  const extra = m.media.length - pics.length;
  const mark = m.kind === 'post' || m.kind === 'photo' ? <FacebookMark size={14} /> : <InstagramMark size={14} />;
  // For a photo the title is its album's name.
  const label = m.kind === 'photo' ? `Photo · ${m.title}` : { post: 'Post', 'ig-post': 'Instagram post', story: 'Story' }[m.kind as 'post'];
  return (
    <Link to={m.link} className={`mem-card${pics.length ? '' : ' text-only'}`}>
      {!!pics.length && (
        <span className={`mem-pics n${pics.length}`}>
          {pics.map((x) => <MediaThumb key={x.url} media={x} size={pics.length === 1 ? 640 : 320} />)}
          {extra > 0 && <span className="mem-pics-more">+{extra}</span>}
        </span>
      )}
      <span className="mem-card-body">
        <span className="mem-meta">{mark} {label} · {time(m.time)}</span>
        {m.kind === 'post' && m.title !== label && <strong>{m.title}</strong>}
        {m.text && <p>{m.text}</p>}
        {!m.text && !pics.length && <p className="muted"><Image size={14} /> Nothing more was saved for this one.</p>}
      </span>
    </Link>
  );
}

function ChatRow({ m }: { m: Memory }) {
  const isMe = useIsMe();
  const others = (m.people ?? []).filter((p) => !isMe(p));
  const name = m.who ?? 'Chat';
  return (
    <Link to={m.link} className="mem-chat">
      <span className="mem-chat-pic">
        {m.photo ? <Avatar name={name} src={m.photo} size={48} /> : others.length > 1 ? <GroupAvatar names={others} size={48} /> : <Avatar name={others[0] ?? name} size={48} />}
        <span className="mem-chat-app">{m.app === 'instagram' ? <InstagramMark size={16} /> : <MessengerMark size={16} />}</span>
      </span>
      <span className="mem-chat-main">
        <span className="mem-chat-top">
          <b>{name}</b>
          <span className="mem-meta">{time(m.time)}</span>
        </span>
        <span className="mem-chat-sub">{plural(m.count ?? 1, 'message')}{m.text ? ` · ${m.text}` : ''}</span>
      </span>
      {!!m.media.length && (
        <span className="mem-chat-pics">
          {m.media.slice(0, 3).map((x) => <img key={x.url} src={thumb(x.url, 160)} loading="lazy" alt="" />)}
        </span>
      )}
    </Link>
  );
}
