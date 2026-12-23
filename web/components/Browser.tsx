import { useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ChevronRight, FileText, Folder, Search } from 'lucide-react';
import type { BrowseNode, Entry, PageData, Platform } from '../../server/types.ts';
import { get, useApi } from '../api.ts';
import { Lightbox } from './Lightbox.tsx';
import { Empty, ErrorBox, Spinner, Waiting } from './Spinner.tsx';
import { fullDateTime, plural } from '../util.ts';
import '../styles/browser.css';
import { MediaThumb } from './MediaThumb.tsx';

const PAGE = 50;

function TreeNode({ node, base, active, depth }: { node: BrowseNode; base: string; active?: string; depth: number }) {
  const contains = (n: BrowseNode): boolean => n.path === active || !!n.children?.some(contains);
  const [open, setOpen] = useState(() => contains(node));
  if (node.path) {
    return (
      <Link to={`${base}/${encodeURIComponent(node.path)}`} className={`tree-leaf${node.path === active ? ' on' : ''}`} style={{ paddingLeft: 12 + depth * 14 }}>
        <FileText size={14} /> {node.name}
      </Link>
    );
  }
  if (!node.children?.length) return null;
  return (
    <div>
      <button className="tree-dir" style={{ paddingLeft: 8 + depth * 14 }} onClick={() => setOpen(!open)}>
        <ChevronRight size={14} className={open ? 'rot' : ''} /> <Folder size={14} /> {node.name}
      </button>
      {open && node.children.map((c) => <TreeNode key={c.path ?? c.name} node={c} base={base} active={active} depth={depth + 1} />)}
    </div>
  );
}

function EntryCard({ e }: { e: Entry }) {
  const [box, setBox] = useState<number | null>(null);
  const visual = e.media.filter((m) => m.kind === 'image' || m.kind === 'video' || m.kind === 'gif' || m.kind === 'sticker');
  const other = e.media.filter((m) => !visual.includes(m));
  return (
    <article className="entry">
      {(e.title || e.time) && (
        <header>
          {e.title && <strong>{e.title}</strong>}
          {e.time ? <time>{fullDateTime(e.time)}</time> : e.timeText ? <time>{e.timeText}</time> : null}
        </header>
      )}
      {e.text.map((t, i) => <p key={i}>{t}</p>)}
      {!!e.fields.length && (
        <dl>
          {e.fields.map((f, i) => (
            <div key={i}>
              <dt>{f.label}</dt>
              <dd>{f.href ? <a href={f.href} target="_blank" rel="noreferrer">{f.value}</a> : f.value}</dd>
            </div>
          ))}
        </dl>
      )}
      {!!visual.length && (
        <div className="entry-media">
          {visual.map((m, i) => (
            <button key={m.url} onClick={() => setBox(i)}>
              <MediaThumb media={m} />
            </button>
          ))}
        </div>
      )}
      {other.map((m) => (m.kind === 'audio' ? <audio key={m.url} src={m.url} controls preload="none" /> : <a key={m.url} href={m.url} target="_blank" rel="noreferrer" className="entry-file"><FileText size={14} /> {m.name}</a>))}
      {!!e.links.length && (
        <ul className="entry-links">
          {e.links.map((l) => <li key={l.href}><a href={l.href} target="_blank" rel="noreferrer">{l.text}</a></li>)}
        </ul>
      )}
      {box !== null && <Lightbox items={visual.map((media) => ({ media, caption: e.title }))} index={box} onIndex={setBox} onClose={() => setBox(null)} />}
    </article>
  );
}

const pageUrl = (path: string, offset: number, q: string) =>
  `/api/page?path=${encodeURIComponent(path)}&offset=${offset}&limit=${PAGE}${q ? `&q=${encodeURIComponent(q)}` : ''}`;

function PageView({ path }: { path: string }) {
  const [q, setQ] = useState('');
  const [query, setQuery] = useState('');
  // The entries on screen, with the filter they belong to. They stay until the new ones are here.
  const [shown, setShown] = useState<{ q: string; page: PageData; entries: Entry[] } | null>(null);
  const [error, setError] = useState<string>();

  useEffect(() => {
    const t = setTimeout(() => setQuery(q), 250);
    return () => clearTimeout(t);
  }, [q]);

  useEffect(() => {
    let live = true;
    setError(undefined);
    get<PageData>(pageUrl(path, 0, query)).then(
      (page) => live && setShown({ q: query, page, entries: page.entries }),
      (e: Error) => live && setError(e.message),
    );
    return () => {
      live = false;
    };
  }, [path, query]);

  if (!shown) return error ? <Empty title="Could not open this page">{error}</Empty> : <Spinner />;
  const { page: data, entries } = shown;
  const showMore = () => {
    setError(undefined);
    get<PageData>(pageUrl(path, entries.length, shown.q)).then(
      // Nothing is added when the filter changed, or a second click already added these.
      (p) => setShown((s) => (s && s.q === shown.q && s.entries.length === p.offset ? { ...s, entries: [...s.entries, ...p.entries] } : s)),
      (e: Error) => setError(e.message),
    );
  };
  return (
    <div className="page-view">
      <header className="page-head">
        <div>
          <h1>{data.title}</h1>
          {data.subtitle && <p className="muted">{data.subtitle}</p>}
        </div>
        <label className="page-search"><Search size={14} /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Filter this page" /></label>
      </header>
      <p className="muted">{plural(data.total, 'item')}</p>
      {entries.map((e, i) => <EntryCard key={i} e={e} />)}
      {!entries.length && <Empty title="Nothing here" />}
      {error && <ErrorBox error={error} />}
      {entries.length < data.total && (
        <button
          className="load-more"
          onClick={showMore}
        >
          Show more ({(data.total - entries.length).toLocaleString()} left)
        </button>
      )}
    </div>
  );
}

/** Explorer for every page in an export that has no dedicated screen. */
export function Browser({ platforms, base, title, theme }: { platforms: Platform[]; base: string; title: string; theme: 'fb' | 'ig' }) {
  const params = useParams();
  const active = params['*'] ? decodeURIComponent(params['*']) : undefined;
  const a = useApi<BrowseNode[]>(`/api/browse/${platforms[0]}`);
  const b = useApi<BrowseNode[]>(platforms[1] ? `/api/browse/${platforms[1]}` : null);
  const tree = useMemo(() => [...(a.data ?? []), ...(b.data ?? [])], [a.data, b.data]);
  const [filter, setFilter] = useState('');
  const filtered = useMemo(() => {
    if (!filter) return tree;
    const n = filter.toLowerCase();
    const prune = (node: BrowseNode): BrowseNode | null => {
      if (node.path) return node.name.toLowerCase().includes(n) ? node : null;
      if (node.name.toLowerCase().includes(n)) return node;
      const kids = (node.children ?? []).map(prune).filter(Boolean) as BrowseNode[];
      return kids.length ? { ...node, children: kids } : null;
    };
    return tree.map(prune).filter(Boolean) as BrowseNode[];
  }, [tree, filter]);

  return (
    <div className={`browser browser-${theme}`}>
      <aside className="browser-tree">
        <h2>{title}</h2>
        <label className="page-search"><Search size={14} /><input value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="Find a page" /></label>
        {!a.data && <Waiting error={a.error} />}
        {b.error && <ErrorBox error={b.error} />}
        {filtered.map((n) => <TreeNode key={(n.path ?? n.name) + filter} node={n} base={base} active={active} depth={0} />)}
      </aside>
      <section className="browser-main">
        {active ? (
          <PageView key={active} path={active} />
        ) : (
          <Empty title={title}>
            Everything else in your download lives here: likes, comments, searches, logins, ads, settings and more. Pick a page on the left.
          </Empty>
        )}
      </section>
    </div>
  );
}
