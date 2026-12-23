import { useCallback, useEffect, useRef, useState, type SetStateAction } from 'react';

// The app's own data lives in the server's database (server/db.ts), not in the browser.
//
// - Settings (prefs): small values like the theme, pane widths and the chat you last opened.
//   The page arrives with them already filled in (app/layout.tsx), so they can be read at once.
// - Per-chat data (useSaved): questions asked about a chat, AI chat conversations. Loaded when
//   the panel opens; saved a moment after each change.
//
// Older versions kept all this in the browser's localStorage. It is moved to the database the
// first time it is read, then removed from the browser.

declare global {
  interface Window {
    __META_REWIND_PREFS__?: Record<string, unknown>;
  }
}

const prefs: Record<string, unknown> = { ...(typeof window !== 'undefined' ? window.__META_REWIND_PREFS__ : undefined) };

export function pref<T>(key: string): T | undefined {
  return prefs[key] as T | undefined;
}

/** Changes a setting; null takes it away. */
export function setPref(key: string, value: unknown): void {
  if (value === null || value === undefined) delete prefs[key];
  else prefs[key] = value;
  patchPrefs({ [key]: value ?? null });
}

function patchPrefs(patch: Record<string, unknown>): Promise<boolean> {
  return fetch('/api/saved/prefs', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(patch), keepalive: true }).then(
    (r) => r.ok,
    () => false,
  );
}

// Settings from before the database: browser key -> setting.
const OLD_PREFS: Record<string, string> = {
  'meta-rewind-theme': 'theme',
  'chat-pane-w:list': 'pane.list',
  'chat-pane-w:panel': 'pane.panel',
};

function moveOldPrefs() {
  if (typeof window === 'undefined') return;
  try {
    const patch: Record<string, unknown> = {};
    for (const [old, key] of Object.entries(OLD_PREFS)) {
      const v = localStorage.getItem(old);
      if (v === null) continue;
      if (!(key in prefs)) patch[key] = prefs[key] = key === 'theme' ? v : Number(v);
    }
    const done = () => Object.keys(OLD_PREFS).forEach((k) => localStorage.removeItem(k));
    if (Object.keys(patch).length) patchPrefs(patch).then((ok) => ok && done());
    else done();
  } catch { /* storage blocked: nothing to move */ }
}
moveOldPrefs();

// Per-chat data from before the database: browser key prefix -> where it is saved now. The
// database copy wins when there is one already.
const OLD_LISTS: [string, (id: string) => string][] = [
  ['meta-rewind-ask:', (id) => `/api/saved/ask/${id}`],
  ['meta-rewind-sim:', (id) => `/api/saved/sim/${id}`],
];

async function moveOldLists() {
  if (typeof window === 'undefined') return;
  let keys: string[];
  try {
    keys = Object.keys(localStorage).filter((k) => OLD_LISTS.some(([p]) => k.startsWith(p)));
  } catch {
    return;
  }
  for (const k of keys) {
    const [prefix, url] = OLD_LISTS.find(([p]) => k.startsWith(p))!;
    const at = url(encodeURIComponent(k.slice(prefix.length)));
    try {
      const old = JSON.parse(localStorage.getItem(k) ?? 'null') as unknown;
      const now = await fetch(at).then((r) => (r.ok ? (r.json() as Promise<unknown>) : Promise.reject(new Error(r.statusText))));
      const empty = now === null || (Array.isArray(now) && !now.length);
      if (empty && old) {
        const r = await fetch(at, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(old) });
        if (!r.ok) continue; // try again next time
      }
      localStorage.removeItem(k);
    } catch { /* server not reachable: try again next time */ }
  }
}
void moveOldLists();

const RETRY_MS = 4000;
// Browsers refuse a `keepalive` request (one that outlives the page) with a body over 64 KB.
const KEEPALIVE_MAX = 60_000;

/** 'failed' is worth another try; 'refused' means the server got it and said no. */
async function put(url: string, value: unknown): Promise<'saved' | 'failed' | 'refused'> {
  const body = new Blob([JSON.stringify(value)], { type: 'application/json' });
  try {
    const r = await fetch(url, { method: 'PUT', body, keepalive: body.size < KEEPALIVE_MAX });
    return r.ok ? 'saved' : r.status >= 500 ? 'failed' : 'refused';
  } catch {
    return 'failed';
  }
}

/**
 * One saved value from the database, such as a chat's questions. `ready` is false until it has
 * loaded (it keeps trying when the server does not answer); changes made before that are not
 * saved. Each change is saved half a second later, and right away when the panel closes. `prepare` trims what is saved; `legacy` is the
 * localStorage key an older version used, moved over when the database has nothing yet.
 */
export function useSaved<T>(
  url: string,
  empty: T,
  opts: { legacy?: string; isEmpty?: (v: T) => boolean; prepare?: (v: T) => T } = {},
): [T, (next: SetStateAction<T>) => void, boolean] {
  const [state, setState] = useState<{ url: string; value: T; ready: boolean }>({ url, value: empty, ready: false });
  const dirty = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const latest = useRef<{ url: string; value: T } | null>(null);
  const optsRef = useRef(opts);
  optsRef.current = opts;
  const open = useRef(false); // false once the panel is closed: a late retry could undo newer changes

  const flush = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    const l = latest.current;
    if (!dirty.current || !l) return;
    dirty.current = false;
    const body = optsRef.current.prepare ? optsRef.current.prepare(l.value) : l.value;
    const legacy = optsRef.current.legacy;
    put(l.url, body).then((r) => {
      if (r === 'saved') {
        // Only now is the browser's own old copy no longer needed.
        try {
          if (legacy) localStorage.removeItem(legacy);
        } catch { /* storage blocked */ }
      } else if (r === 'failed' && open.current && !dirty.current && latest.current === l) {
        dirty.current = true;
        timer.current = setTimeout(flush, RETRY_MS);
      }
    });
  }, []);

  useEffect(() => {
    let live = true;
    let again: ReturnType<typeof setTimeout> | undefined;
    open.current = true;
    const { legacy, isEmpty } = optsRef.current;
    const load = () => fetch(url)
      .then((r) => (r.ok ? (r.json() as Promise<T | null>) : Promise.reject(new Error(r.statusText))))
      .then((got) => {
        if (!live) return;
        let value = got ?? empty;
        if (legacy && (got === null || isEmpty?.(value))) {
          try {
            const old = localStorage.getItem(legacy);
            if (old !== null) {
              value = JSON.parse(old) as T;
              dirty.current = true; // save it to the database; flush() then drops this copy
            }
          } catch { /* nothing usable to move */ }
        }
        latest.current = { url, value };
        setState({ url, value, ready: true });
        if (dirty.current) flush();
      })
      // Never go on with an empty value here: the next change would replace what is saved.
      .catch(() => {
        if (live) again = setTimeout(load, RETRY_MS);
      });
    load();
    return () => {
      live = false;
      open.current = false;
      clearTimeout(again);
      flush();
    };
    // `empty` is a fresh value each render; only the address matters.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [url, flush]);

  useEffect(() => {
    const away = () => flush();
    window.addEventListener('pagehide', away);
    return () => window.removeEventListener('pagehide', away);
  }, [flush]);

  const set = useCallback(
    (next: SetStateAction<T>) => {
      setState((s) => {
        if (!s.ready) return s;
        const value = typeof next === 'function' ? (next as (v: T) => T)(s.value) : next;
        if (value === s.value) return s;
        latest.current = { url: s.url, value };
        dirty.current = true;
        if (timer.current) clearTimeout(timer.current);
        timer.current = setTimeout(flush, 500);
        return { ...s, value };
      });
    },
    [flush],
  );

  const fresh = state.url === url;
  return [fresh ? state.value : empty, set, fresh && state.ready];
}
