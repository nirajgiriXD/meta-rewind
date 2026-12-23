// Shared by the Next.js route handlers in app/: one Store for the whole server, plus small helpers.
import fs from 'node:fs';
import path from 'node:path';
import { Readable } from 'node:stream';
import { Store } from './store.ts';
import type { ChatApp } from './types.ts';

// Kept on globalThis so a code reload in development does not read every export again.
const g = globalThis as typeof globalThis & { __metaRewindStore?: Store };

export function getStore(): Store {
  if (!g.__metaRewindStore) {
    const s = new Store();
    s.load();
    g.__metaRewindStore = s;
  }
  return g.__metaRewindStore;
}

/** A fresh store, so nothing read from the old files is kept. */
export function reloadStore(): void {
  const s = new Store();
  s.load();
  g.__metaRewindStore = s;
}

export function num(v: string | null | undefined, d: number): number {
  return v !== null && v !== undefined && v !== '' && Number.isFinite(Number(v)) ? Number(v) : d;
}

export const appOf = (v: string | null): ChatApp => (v === 'instagram' ? 'instagram' : 'messenger');

export const query = (req: Request) => new URL(req.url).searchParams;

export const notFound = (error = 'Not found') => Response.json({ error }, { status: 404 });

/** Runs a handler and turns a thrown error into a JSON 500, the way the old server did. */
export async function guard(fn: () => Response | Promise<Response>): Promise<Response> {
  try {
    return await fn();
  } catch (e) {
    console.error(e);
    return Response.json({ error: (e as Error).message }, { status: 500 });
  }
}

/** The file a /media/<export>/<path> or /thumb/<export>/<path> address points to, if it is inside a known export. */
export const mediaFile = (req: Request, prefix: '/media/' | '/thumb/') => mediaFileAt(new URL(req.url).pathname, prefix);

export function mediaFileAt(pathname: string, prefix: '/media/' | '/thumb/'): string | null {
  if (!pathname.startsWith(prefix)) return null;
  let parts: string[];
  try {
    parts = pathname.slice(prefix.length).split('/').filter(Boolean).map((p) => decodeURIComponent(p));
  } catch {
    return null;
  }
  const src = getStore().sources.find((s) => s.id === parts[0]);
  if (!src) return null;
  const file = path.resolve(src.root, ...parts.slice(1));
  return file.startsWith(src.root + path.sep) && fs.existsSync(file) && fs.statSync(file).isFile() ? file : null;
}

const TYPES: Record<string, string> = {
  '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.gif': 'image/gif', '.webp': 'image/webp',
  '.bmp': 'image/bmp', '.svg': 'image/svg+xml', '.heic': 'image/heic', '.ico': 'image/x-icon',
  '.mp4': 'video/mp4', '.m4v': 'video/mp4', '.mov': 'video/quicktime', '.webm': 'video/webm', '.3gp': 'video/3gpp',
  '.mp3': 'audio/mpeg', '.m4a': 'audio/mp4', '.aac': 'audio/aac', '.ogg': 'audio/ogg', '.oga': 'audio/ogg',
  '.opus': 'audio/ogg', '.wav': 'audio/wav', '.amr': 'audio/amr',
  '.pdf': 'application/pdf', '.txt': 'text/plain; charset=utf-8', '.json': 'application/json; charset=utf-8',
  '.html': 'text/html; charset=utf-8', '.htm': 'text/html; charset=utf-8', '.csv': 'text/csv; charset=utf-8',
};

const UNKNOWN_TYPE = 'application/octet-stream';

export const mediaType = (file: string) => TYPES[path.extname(file).toLowerCase()] ?? UNKNOWN_TYPE;

/** Sends a file like Express's sendFile: type, caching, "not modified" answers and byte ranges (video seeking needs those). */
export function sendFile(req: Request, file: string, maxAgeSeconds: number): Response {
  const stat = fs.statSync(file);
  const type = mediaType(file);
  const headers = new Headers({
    'Content-Type': type,
    'Cache-Control': `public, max-age=${maxAgeSeconds}`,
    'Last-Modified': stat.mtime.toUTCString(),
    'Accept-Ranges': 'bytes',
  });
  // These files came from other people. A web page or SVG among them may not run scripts here,
  // where it could read every chat.
  if (type !== UNKNOWN_TYPE) headers.set('X-Content-Type-Options', 'nosniff');
  if (/html|svg/.test(type)) headers.set('Content-Security-Policy', "sandbox; default-src 'none'; img-src data:; style-src 'unsafe-inline'");
  const since = req.headers.get('if-modified-since');
  if (since && Math.floor(stat.mtimeMs / 1000) <= Math.floor(Date.parse(since) / 1000)) {
    return new Response(null, { status: 304, headers });
  }
  const size = stat.size;
  const range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.get('range') ?? '');
  if (range && (range[1] || range[2])) {
    let start = range[1] ? Number(range[1]) : size - Number(range[2]);
    let end = range[1] && range[2] ? Number(range[2]) : size - 1;
    start = Math.max(0, start);
    end = Math.min(end, size - 1);
    if (start > end || start >= size) {
      headers.set('Content-Range', `bytes */${size}`);
      return new Response(null, { status: 416, headers });
    }
    headers.set('Content-Range', `bytes ${start}-${end}/${size}`);
    headers.set('Content-Length', String(end - start + 1));
    return new Response(toWeb(fs.createReadStream(file, { start, end })), { status: 206, headers });
  }
  headers.set('Content-Length', String(size));
  return new Response(toWeb(fs.createReadStream(file)), { status: 200, headers });
}

const toWeb = (s: fs.ReadStream) => Readable.toWeb(s) as unknown as ReadableStream<Uint8Array>;
