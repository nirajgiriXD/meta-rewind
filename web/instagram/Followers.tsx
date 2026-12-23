import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Search } from 'lucide-react';
import type { Person } from '../../server/types.ts';
import { useApi } from '../api.ts';
import { Avatar } from '../components/Avatar.tsx';
import { Waiting } from '../components/Spinner.tsx';
import { fullDate } from '../util.ts';

export default function Followers() {
  const [params, setParams] = useSearchParams();
  const tab = params.get('tab') === 'following' ? 'following' : params.get('tab') === 'notback' ? 'notback' : 'followers';
  const { data, error } = useApi<{ followers: Person[]; following: Person[] }>('/api/instagram/followers');
  const [q, setQ] = useState('');
  if (!data) return <Waiting error={error} />;
  const followerSet = new Set(data.followers.map((f) => f.name));
  const notBack = data.following.filter((f) => !followerSet.has(f.name));
  const list = (tab === 'followers' ? data.followers : tab === 'following' ? data.following : notBack).filter((p) => p.name.toLowerCase().includes(q.toLowerCase()));
  return (
    <div className="ig-follow">
      <nav className="ig-tabs">
        <button className={tab === 'followers' ? 'on' : ''} onClick={() => setParams({})}>{data.followers.length} FOLLOWERS</button>
        <button className={tab === 'following' ? 'on' : ''} onClick={() => setParams({ tab: 'following' })}>{data.following.length} FOLLOWING</button>
        <button className={tab === 'notback' ? 'on' : ''} onClick={() => setParams({ tab: 'notback' })}>{notBack.length} DON'T FOLLOW YOU BACK</button>
      </nav>
      <label className="ig-search"><Search size={16} /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search" /></label>
      <ul className="ig-people">
        {list.map((p) => (
          <li key={p.name}>
            <Avatar name={p.name} size={44} />
            <span>
              <strong>{p.href ? <a href={p.href} target="_blank" rel="noreferrer">{p.name}</a> : p.name}</strong>
              {p.time && <small className="muted">{tab === 'followers' ? 'Followed you' : 'You followed'} on {fullDate(p.time)}</small>}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}
