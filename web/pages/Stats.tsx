import { useState, type ReactNode } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { BarChart3, CalendarHeart, Moon, Sparkles } from 'lucide-react';
import type { Stats } from '../../server/types.ts';
import { useApi } from '../api.ts';
import { Avatar, GroupAvatar } from '../components/Avatar.tsx';
import { Empty, ErrorBox, Spinner } from '../components/Spinner.tsx';
import { InstagramMark, MessengerMark } from '../components/Marks.tsx';
import { useIsMe } from '../owner.tsx';
import { fullDate, fullDateTime } from '../util.ts';
import '../styles/stats.css';

const WEEKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const full = (n: number) => n.toLocaleString();
const compact = (n: number) => (n >= 10_000 ? new Intl.NumberFormat(undefined, { notation: 'compact', maximumFractionDigits: 1 }).format(n) : full(n));
const hourName = (h: number) => (h === 0 ? '12 AM' : h < 12 ? `${h} AM` : h === 12 ? '12 PM' : `${h - 12} PM`);
const pct = (part: number, whole: number) => (whole ? `${Math.round((part / whole) * 100)}%` : '0%');

/** A round top for the axis: 1, 2 or 5 times a power of ten. */
function niceMax(v: number): number {
  if (v <= 0) return 1;
  const p = 10 ** Math.floor(Math.log10(v));
  return ([1, 2, 5, 10].find((k) => k * p >= v) ?? 10) * p;
}

interface Tip { x: number; y: number; value: string; label: string }

export default function StatsPage() {
  const [params, setParams] = useSearchParams();
  const year = Number(params.get('year')) || null;
  const { data, error } = useApi<Stats>(`/api/stats${year ? `?year=${year}` : ''}`);
  const [tip, setTip] = useState<Tip | null>(null);

  if (error) return <ErrorBox error={error} />;
  if (!data) return <Spinner label="Counting your messages…" />;
  const t = data.totals;
  const peakHour = data.hours.indexOf(Math.max(...data.hours));
  const peakDay = data.weekdays.indexOf(Math.max(...data.weekdays));
  const night = [22, 23, 0, 1, 2, 3].reduce((n, h) => n + data.hours[h], 0);
  const show = (e: React.PointerEvent | React.FocusEvent, label: string, value: string) => {
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    setTip({ x: r.left + r.width / 2, y: r.top, label, value });
  };
  const hide = () => setTip(null);

  return (
    <div className="page stats-page">
      <header className="stats-head">
        <h1><BarChart3 size={28} /> Your chats in numbers</h1>
        <nav className="stats-years" aria-label="Year">
          <button className={year === null ? 'on' : ''} onClick={() => setParams({}, { replace: true })}>All years</button>
          {data.years.map((y) => (
            <button key={y} className={year === y ? 'on' : ''} onClick={() => setParams({ year: String(y) }, { replace: true })}>{y}</button>
          ))}
        </nav>
      </header>

      {!t.messages ? (
        <Empty title="No messages here">There are no chat messages {year ? `in ${year}` : 'in your archive'}.</Empty>
      ) : (
        <>
          <section className="stats-hero">
            <span className="stats-hero-label">Messages {year ? `in ${year}` : 'in all years'}</span>
            <span className="stats-hero-value">{full(t.messages)}</span>
            <span className="stats-hero-sub">You sent {full(t.sent)} ({pct(t.sent, t.messages)}) and got {full(t.received)}</span>
          </section>

          <section className="stats-tiles">
            <Tile label="Chats with messages" value={t.chats} />
            <Tile label="Days you chatted" value={t.activeDays} />
            <Tile label="Photos" value={t.photos} />
            <Tile label="Videos" value={t.videos} />
            <Tile label="Voice messages" value={t.voice} />
            <Tile label="Calls" value={t.calls} />
          </section>

          <div className="stats-grid">
            {year === null && data.perYear.length > 1 && (
              <Card title="Messages per year" note={`Most in ${data.perYear.reduce((a, b) => (b.messages > a.messages ? b : a)).year}`} wide>
                <Columns
                  items={data.perYear.map((p) => ({ key: String(p.year), label: String(p.year), value: p.messages, detail: `${full(p.sent)} sent · ${full(p.received)} received` }))}
                  labelAll
                  onShow={show}
                  onHide={hide}
                  onPick={(k) => setParams({ year: k }, { replace: true })}
                />
                <NumbersTable head={['Year', 'Messages', 'Sent', 'Received']} rows={data.perYear.map((p) => [String(p.year), full(p.messages), full(p.sent), full(p.received)])} />
              </Card>
            )}

            <Card title="Time of day" note={`Busiest at ${hourName(peakHour)}`} wide>
              <Columns
                items={data.hours.map((v, h) => ({ key: String(h), label: h % 6 === 0 ? hourName(h) : '', value: v, detail: `${hourName(h)} to ${hourName((h + 1) % 24)}` }))}
                peak={peakHour}
                onShow={show}
                onHide={hide}
              />
              <NumbersTable head={['Hour', 'Messages']} rows={data.hours.map((v, h) => [hourName(h), full(v)])} />
            </Card>

            <Card title="Day of the week" note={`Busiest on ${WEEKDAYS[peakDay]}`}>
              <Bars items={data.weekdays.map((v, i) => ({ key: WEEKDAYS[i], label: <span>{WEEKDAYS[i]}</span>, value: v }))} onShow={show} onHide={hide} />
              <NumbersTable head={['Day', 'Messages']} rows={data.weekdays.map((v, i) => [WEEKDAYS[i], full(v)])} />
            </Card>

            <Card title="Fun facts">
              <ul className="stats-facts">
                {data.busiestDay && (
                  <li>
                    <CalendarHeart size={20} />
                    <span>
                      Your busiest day was <Link to={data.busiestDay.link}>{fullDate(new Date(`${data.busiestDay.date}T12:00:00`).getTime())}</Link>, with{' '}
                      <b>{full(data.busiestDay.messages)}</b> messages in {data.busiestDay.chats} {data.busiestDay.chats === 1 ? 'chat' : 'chats'}.
                    </span>
                  </li>
                )}
                <li>
                  <Moon size={20} />
                  <span><b>{pct(night, t.messages)}</b> of your messages were sent or received between 10 PM and 4 AM.</span>
                </li>
                {data.first && (
                  <li>
                    <Sparkles size={20} />
                    <span>
                      The first message {year ? `of ${year}` : 'in your archive'} was from <b>{data.first.sender}</b> in{' '}
                      <Link to={data.first.link}>{data.first.title}</Link> on {fullDateTime(data.first.time)}
                      {data.first.text ? <>: <q>{data.first.text}</q></> : '.'}
                    </span>
                  </li>
                )}
              </ul>
            </Card>

            <Card title="Top chats" note="By messages" wide>
              <Bars
                items={data.topChats.map((c) => ({
                  key: c.id,
                  label: <ChatLabel chat={c} />,
                  value: c.messages,
                  detail: `${full(c.sent)} from you`,
                }))}
                onShow={show}
                onHide={hide}
              />
              <NumbersTable head={['Chat', 'Messages', 'From you']} rows={data.topChats.map((c) => [c.title, full(c.messages), full(c.sent)])} />
            </Card>
          </div>
        </>
      )}

      {tip && (
        <div className="viz-tip" style={{ left: tip.x, top: tip.y }} role="tooltip">
          <strong>{tip.value}</strong>
          <span>{tip.label}</span>
        </div>
      )}
    </div>
  );
}

function Tile({ label, value }: { label: string; value: number }) {
  return (
    <div className="stats-tile">
      <span className="stats-tile-label">{label}</span>
      <span className="stats-tile-value" title={full(value)}>{compact(value)}</span>
    </div>
  );
}

function Card({ title, note, wide, children }: { title: string; note?: string; wide?: boolean; children: ReactNode }) {
  return (
    <section className={`stats-card${wide ? ' wide' : ''}`}>
      <header>
        <h2>{title}</h2>
        {note && <span>{note}</span>}
      </header>
      {children}
    </section>
  );
}

function NumbersTable({ head, rows }: { head: string[]; rows: string[][] }) {
  return (
    <details className="viz-table">
      <summary>See the numbers</summary>
      <table>
        <thead><tr>{head.map((h) => <th key={h}>{h}</th>)}</tr></thead>
        <tbody>{rows.map((r, i) => <tr key={i}>{r.map((c, j) => <td key={j}>{c}</td>)}</tr>)}</tbody>
      </table>
    </details>
  );
}

type ShowTip = (e: React.PointerEvent | React.FocusEvent, label: string, value: string) => void;

/** Vertical columns from one baseline. Values print on the cap for every column
 *  (labelAll) or only on the peak; the rest are in the tooltip and the table. */
function Columns({ items, peak, labelAll, onShow, onHide, onPick }: {
  items: { key: string; label: string; value: number; detail?: string }[];
  peak?: number;
  labelAll?: boolean;
  onShow: ShowTip;
  onHide: () => void;
  onPick?: (key: string) => void;
}) {
  const top = niceMax(Math.max(...items.map((i) => i.value)));
  return (
    <div className="viz-cols" style={{ '--n': items.length } as React.CSSProperties}>
      <div className="viz-grid" aria-hidden>
        {[1, 0.5, 0].map((f) => <span key={f} style={{ bottom: `${f * 100}%` }}><em>{compact(top * f)}</em></span>)}
      </div>
      <div className="viz-cols-plot">
        {items.map((it, i) => {
          const label = `${it.detail ?? it.label}`;
          const value = `${full(it.value)} messages`;
          const Tag = onPick ? 'button' : 'div';
          return (
            <Tag
              key={it.key}
              className="viz-col"
              tabIndex={0}
              aria-label={`${label}: ${value}`}
              onPointerEnter={(e) => onShow(e, label, value)}
              onPointerLeave={onHide}
              onFocus={(e) => onShow(e, label, value)}
              onBlur={onHide}
              onClick={onPick ? () => onPick(it.key) : undefined}
            >
              <span className="viz-col-bar" style={{ height: `${(it.value / top) * 100}%` }}>
                {(labelAll || i === peak) && <b>{compact(it.value)}</b>}
              </span>
            </Tag>
          );
        })}
      </div>
      <div className="viz-cols-axis" aria-hidden>
        {items.map((it) => <span key={it.key}>{it.label}</span>)}
      </div>
    </div>
  );
}

/** Horizontal bars, each with its value at the tip. */
function Bars({ items, onShow, onHide }: {
  items: { key: string; label: ReactNode; value: number; detail?: string }[];
  onShow: ShowTip;
  onHide: () => void;
}) {
  const max = Math.max(...items.map((i) => i.value), 1);
  return (
    <div className="viz-bars">
      {items.map((it) => {
        const value = `${full(it.value)} messages`;
        return (
          <div key={it.key} className="viz-bar-row">
            <span className="viz-bar-label">{it.label}</span>
            <span
              className="viz-bar-track"
              tabIndex={0}
              aria-label={`${it.key}: ${value}`}
              onPointerEnter={(e) => onShow(e, it.detail ?? it.key, value)}
              onPointerLeave={onHide}
              onFocus={(e) => onShow(e, it.detail ?? it.key, value)}
              onBlur={onHide}
            >
              <span className="viz-bar" style={{ width: `${(it.value / max) * 100}%` }} />
              <b>{compact(it.value)}</b>
            </span>
          </div>
        );
      })}
    </div>
  );
}

function ChatLabel({ chat }: { chat: Stats['topChats'][number] }) {
  const isMe = useIsMe();
  const others = chat.people.filter((p) => !isMe(p));
  const base = chat.app === 'instagram' ? '/instagram/direct' : '/messenger';
  return (
    <Link to={`${base}/${chat.id}`} className="stats-chat">
      {chat.photo ? <Avatar name={chat.title} src={chat.photo} size={24} /> : chat.isGroup && others.length > 1 ? <GroupAvatar names={others} size={24} /> : <Avatar name={others[0] ?? chat.title} size={24} />}
      <span>{chat.title}</span>
      {chat.app === 'instagram' ? <InstagramMark size={12} /> : <MessengerMark size={12} />}
    </Link>
  );
}

