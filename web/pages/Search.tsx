import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Search as SearchIcon } from 'lucide-react';
import type { SearchHit } from '../../server/types.ts';
import { get } from '../api.ts';
import { Avatar } from '../components/Avatar.tsx';
import { Empty, Spinner } from '../components/Spinner.tsx';
import { InstagramMark, MessengerMark } from '../components/Marks.tsx';
import { Highlight, matchedText } from '../messenger/ChatInfo.tsx';
import { fullDateTime, plural } from '../util.ts';
import '../styles/pages.css';

export default function SearchPage() {
  const [params, setParams] = useSearchParams();
  const q = params.get('q') ?? '';
  const [input, setInput] = useState(q);
  const [res, setRes] = useState<{ total: number; hits: SearchHit[] } | null>(null);
  const [busy, setBusy] = useState(false);
  const [app, setApp] = useState<'all' | 'messenger' | 'instagram'>('all');

  useEffect(() => {
    if (!q.trim()) return setRes(null);
    setBusy(true);
    get<{ total: number; hits: SearchHit[] }>(`/api/search?q=${encodeURIComponent(q)}&limit=500${app !== 'all' ? `&app=${app}` : ''}`)
      .then(setRes)
      .finally(() => setBusy(false));
  }, [q, app]);

  return (
    <div className="page">
      <header className="page-hero">
        <h1><SearchIcon size={26} /> Search everything</h1>
        <form onSubmit={(e) => { e.preventDefault(); setParams(input.trim() ? { q: input.trim() } : {}); }} className="big-search">
          <input autoFocus value={input} onChange={(e) => setInput(e.target.value)} placeholder="Words, names, links…" />
          <button type="submit">Search</button>
        </form>
        <div className="chip-row center">
          {(['all', 'messenger', 'instagram'] as const).map((a) => (
            <button key={a} className={app === a ? 'on' : ''} onClick={() => setApp(a)}>{a === 'all' ? 'All chats' : a === 'messenger' ? 'Messenger' : 'Instagram'}</button>
          ))}
        </div>
      </header>
      {busy && <Spinner />}
      {res && (
        <>
          <p className="muted center">{plural(res.total, 'message')} found{res.total > res.hits.length ? ` · showing the newest ${res.hits.length}` : ''}</p>
          <ul className="search-results">
            {res.hits.map((h) => (
              <li key={h.message.id}>
                <Link to={`${h.app === 'instagram' ? '/instagram/direct' : '/messenger'}/${h.threadId}?at=${h.index}`}>
                  <Avatar name={h.message.sender} size={40} />
                  <span>
                    <span className="sr-top">
                      <strong>{h.message.sender}</strong>
                      <span className="muted">in {h.threadTitle}</span>
                      {h.app === 'instagram' ? <InstagramMark size={14} /> : <MessengerMark size={14} />}
                      <small className="muted">{fullDateTime(h.message.time)}</small>
                    </span>
                    <Highlight text={matchedText(h.message, q)} q={q} />
                  </span>
                </Link>
              </li>
            ))}
          </ul>
          {!res.hits.length && <Empty title="No matches">Try fewer or different words.</Empty>}
        </>
      )}
    </div>
  );
}
