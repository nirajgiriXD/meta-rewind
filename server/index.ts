import fs from 'node:fs';
import path from 'node:path';
import express, { type Request, type Response } from 'express';
import { Store } from './store.ts';
import { canThumb, THUMB_SIZES, thumbFor } from './thumbs.ts';
import type { ChatApp, MessagePage, ThreadFilter, ThreadPage, ThreadSummary } from './types.ts';

const PORT = Number(process.env.PORT ?? 5179);
const serveWeb = process.argv.includes('--serve-web');

let store = new Store();
store.load();

const app = express();
const api = express.Router();

const num = (v: unknown, d: number) => (Number.isFinite(Number(v)) && v !== undefined && v !== '' ? Number(v) : d);
const appOf = (v: unknown): ChatApp => (v === 'instagram' ? 'instagram' : 'messenger');

api.get('/overview', (_req, res) => {
  res.json(store.overview());
});

api.post('/reload', (_req, res) => {
  // A fresh store, so nothing read from the old files is kept.
  const next = new Store();
  next.load();
  store = next;
  res.json({ ok: true });
});

// ---- chats (Messenger = Facebook chats + encrypted chats; Instagram Direct)
// The chat list is served in pages; the web app asks for more as you scroll.
api.get('/threads', (req, res) => {
  const all = store.threadList(appOf(req.query.app));
  const q = String(req.query.q ?? '').toLowerCase().trim();
  const filter = String(req.query.filter ?? 'inbox') as ThreadFilter;
  const isRequest = (t: ThreadSummary) => t.folder === 'filtered' || t.folder === 'requests';
  const list = all.filter((t) => {
    if (q && !t.title.toLowerCase().includes(q) && !t.participants.some((p) => !store.ownerNames.has(p) && p.toLowerCase().includes(q))) return false;
    if (filter === 'groups') return t.isGroup;
    if (filter === 'archived') return t.folder === 'archived';
    if (filter === 'requests') return isRequest(t);
    return t.folder === 'inbox';
  });
  const offset = Math.max(0, num(req.query.offset, 0));
  const limit = Math.min(Math.max(1, num(req.query.limit, 30)), 100);
  const page: ThreadPage = {
    total: list.length,
    offset,
    counts: { groups: all.filter((t) => t.isGroup).length, archived: all.filter((t) => t.folder === 'archived').length, requests: all.filter(isRequest).length },
    threads: list.slice(offset, offset + limit),
  };
  res.json(page);
});

api.get('/threads/:id', (req, res) => {
  const t = store.thread(req.params.id);
  if (!t) return void res.status(404).json({ error: 'Chat not found' });
  res.json(t.summary);
});

api.get('/threads/:id/messages', (req, res) => {
  const t = store.thread(req.params.id);
  if (!t) return void res.status(404).json({ error: 'Chat not found' });
  const total = t.messages.length;
  const limit = Math.min(num(req.query.limit, 100), 500);
  const start = Math.max(0, Math.min(num(req.query.start, total - limit), total));
  const page: MessagePage = { start, total, messages: t.messages.slice(start, start + limit) };
  res.json(page);
});

api.get('/threads/:id/media', (req, res) => {
  res.json(store.threadMedia(req.params.id));
});

api.get('/threads/:id/index-at', (req, res) => {
  const index = store.indexAt(req.params.id, num(req.query.time, 0));
  res.json({ index, time: store.thread(req.params.id)?.messages[index]?.time ?? null });
});

api.get('/search', (req, res) => {
  const q = String(req.query.q ?? '');
  res.json(store.search(q, { threadId: req.query.thread as string | undefined, app: req.query.app ? appOf(req.query.app) : undefined, limit: num(req.query.limit, 200) }));
});

// ---- Facebook
api.get('/facebook/profile', (_req, res) => res.json(store.fbProfile()));
api.get('/facebook/posts', (_req, res) => res.json(store.fbPosts()));
api.get('/facebook/albums', (_req, res) => res.json(store.fbAlbums()));
api.get('/facebook/friends', (_req, res) => res.json(store.fbFriends()));

// ---- Instagram
api.get('/instagram/profile', (_req, res) => res.json(store.igProfile()));
api.get('/instagram/posts', (_req, res) => res.json(store.igPosts()));
api.get('/instagram/stories', (_req, res) => res.json(store.igStories()));
api.get('/instagram/followers', (_req, res) => res.json({ followers: store.igFollowers(), following: store.igFollowing() }));

// ---- every other page in an export
api.get('/browse/:platform', (req, res) => {
  const p = req.params.platform;
  if (p !== 'facebook' && p !== 'instagram' && p !== 'messenger') return void res.status(404).end();
  res.json(store.browseTree(p));
});

api.get('/page', (req, res) => {
  const data = store.browsePage(String(req.query.path ?? ''), num(req.query.offset, 0), Math.min(num(req.query.limit, 50), 500), req.query.q as string | undefined);
  if (!data) return void res.status(404).json({ error: 'Page not found' });
  res.json(data);
});

api.get('/search/archive', (req, res) => {
  res.json(store.searchArchive(String(req.query.q ?? '')));
});

api.get('/stats', (req, res) => {
  const y = Number(req.query.year);
  res.json(store.stats(Number.isInteger(y) && y > 1900 ? y : null));
});

api.get('/memories', (req, res) => {
  const now = new Date();
  res.json(store.memories(num(req.query.month, now.getMonth() + 1), num(req.query.day, now.getDate())));
});

api.use((err: Error, _req: Request, res: Response, _next: unknown) => {
  console.error(err);
  res.status(500).json({ error: err.message });
});

app.use('/api', api);

// ---- media files from inside the exports. Only files under a known export are served.
function mediaFile(urlPath: string): string | null {
  const parts = urlPath.split('/').filter(Boolean).map((p) => decodeURIComponent(p));
  const src = store.sources.find((s) => s.id === parts[0]);
  if (!src) return null;
  const file = path.resolve(src.root, ...parts.slice(1));
  return file.startsWith(src.root + path.sep) && fs.existsSync(file) ? file : null;
}

app.use('/media', (req, res) => {
  const file = mediaFile(req.path);
  if (!file) return void res.status(404).end();
  res.sendFile(file, { maxAge: '7d' });
});

// Same files, made small: /thumb/<export>/<path>?w=160|320|640
app.use('/thumb', async (req, res) => {
  const file = mediaFile(req.path);
  if (!file || !canThumb(file)) return void res.status(404).end();
  const asked = Number(req.query.w);
  const w = THUMB_SIZES.find((s) => s >= asked) ?? 320;
  try {
    res.sendFile(await thumbFor(file, w), { maxAge: '30d', dotfiles: 'allow' });
  } catch {
    res.status(415).end();
  }
});

if (serveWeb) {
  const dist = path.resolve('dist');
  app.use(express.static(dist));
  app.use((_req, res) => res.sendFile(path.join(dist, 'index.html')));
}

app.listen(PORT, '127.0.0.1', () => {
  console.log(`[meta-rewind] ${serveWeb ? 'app' : 'API'} on http://localhost:${PORT}`);
});
