import { appOf, getStore, guard, num, query } from '@/server/runtime.ts';
import type { ThreadFilter, ThreadPage, ThreadSummary } from '@/server/types.ts';

// Messenger = Facebook chats + encrypted chats; Instagram Direct. The chat list is served in
// pages; the web app asks for more as you scroll.
export const GET = (req: Request) => guard(() => {
  const store = getStore();
  const q = query(req);
  const all = store.threadList(appOf(q.get('app')));
  const text = (q.get('q') ?? '').toLowerCase().trim();
  const filter = (q.get('filter') ?? 'inbox') as ThreadFilter;
  const isRequest = (t: ThreadSummary) => t.folder === 'filtered' || t.folder === 'requests';
  const list = all.filter((t) => {
    if (text && !t.title.toLowerCase().includes(text) && !t.participants.some((p) => !store.ownerNames.has(p) && p.toLowerCase().includes(text))) return false;
    if (filter === 'groups') return t.isGroup;
    if (filter === 'archived') return t.folder === 'archived';
    if (filter === 'requests') return isRequest(t);
    return t.folder === 'inbox';
  });
  const offset = Math.max(0, num(q.get('offset'), 0));
  const limit = Math.min(Math.max(1, num(q.get('limit'), 30)), 100);
  const page: ThreadPage = {
    total: list.length,
    offset,
    counts: { groups: all.filter((t) => t.isGroup).length, archived: all.filter((t) => t.folder === 'archived').length, requests: all.filter(isRequest).length },
    threads: list.slice(offset, offset + limit),
  };
  return Response.json(page);
});
