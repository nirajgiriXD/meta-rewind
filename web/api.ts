import { useEffect, useState } from 'react';

const cache = new Map<string, unknown>();
const inflight = new Map<string, Promise<unknown>>();

/** fetch, but when the app's server is not running it says so, not just "Failed to fetch". */
export async function ask(url: string, init?: RequestInit): Promise<Response> {
  try {
    return await fetch(url, init);
  } catch (e) {
    if (init?.signal?.aborted) throw e;
    throw new Error('The app’s server is not answering. Start it with “npm run dev”, then try again.');
  }
}

export async function get<T>(url: string): Promise<T> {
  if (cache.has(url)) return cache.get(url) as T;
  let p = inflight.get(url) as Promise<T> | undefined;
  if (!p) {
    p = ask(url).then(async (r) => {
      if (!r.ok) throw new Error((await r.json().catch(() => null))?.error ?? `${r.status} ${r.statusText}`);
      return r.json() as Promise<T>;
    });
    inflight.set(url, p);
  }
  try {
    const v = await p;
    cache.set(url, v);
    return v;
  } finally {
    inflight.delete(url);
  }
}

export function useApi<T>(url: string | null): { data: T | undefined; error: string | undefined; loading: boolean } {
  const [state, setState] = useState<{ url: string | null; data?: T; error?: string }>(() => ({
    url,
    data: url && cache.has(url) ? (cache.get(url) as T) : undefined,
  }));
  useEffect(() => {
    if (!url) return;
    let live = true;
    if (cache.has(url)) setState({ url, data: cache.get(url) as T });
    else {
      setState({ url });
      get<T>(url).then(
        (data) => live && setState({ url, data }),
        (e: Error) => live && setState({ url, error: e.message }),
      );
    }
    return () => {
      live = false;
    };
  }, [url]);
  const fresh = state.url === url;
  return { data: fresh ? state.data : undefined, error: fresh ? state.error : undefined, loading: !!url && fresh && !state.data && !state.error };
}
