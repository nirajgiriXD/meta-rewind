import { useState } from 'react';
import { Search } from 'lucide-react';
import type { FbFriends, Person } from '../../server/types.ts';
import { useApi } from '../api.ts';
import { Avatar } from '../components/Avatar.tsx';
import { Waiting } from '../components/Spinner.tsx';
import { fullDate, plural } from '../util.ts';

const TABS: { key: keyof FbFriends; label: string; verb: string }[] = [
  { key: 'friends', label: 'All friends', verb: 'Friends since' },
  { key: 'following', label: 'Following', verb: 'Followed on' },
  { key: 'sentRequests', label: 'Sent requests', verb: 'Sent on' },
  { key: 'receivedRequests', label: 'Received requests', verb: 'Received on' },
  { key: 'removed', label: 'Removed', verb: 'Removed on' },
];

export default function Friends() {
  const { data, error } = useApi<FbFriends>('/api/facebook/friends');
  const [tab, setTab] = useState<keyof FbFriends>('friends');
  const [q, setQ] = useState('');
  if (!data) return <Waiting error={error} />;
  const t = TABS.find((x) => x.key === tab)!;
  const list: Person[] = data[tab].filter((p) => p.name.toLowerCase().includes(q.toLowerCase()));
  return (
    <div className="fb-card">
      <div className="fb-card-head">
        <h2>Friends</h2>
        <label className="fb-search small"><Search size={14} /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search" /></label>
      </div>
      <nav className="fb-subtabs">
        {TABS.filter((x) => data[x.key].length).map((x) => (
          <button key={x.key} className={tab === x.key ? 'on' : ''} onClick={() => setTab(x.key)}>
            {x.label} <span className="muted">{data[x.key].length}</span>
          </button>
        ))}
      </nav>
      <p className="muted">{plural(list.length, 'person').replace('persons', 'people')}</p>
      <ul className="fb-friend-grid">
        {list.map((p, i) => (
          <li key={p.name + i}>
            <Avatar name={p.name} size={80} />
            <span>
              <strong>{p.href ? <a href={p.href} target="_blank" rel="noreferrer">{p.name}</a> : p.name}</strong>
              {p.time && <small className="muted">{t.verb} {fullDate(p.time)}</small>}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}
