import { getStore, guard, notFound, num, query } from '@/server/runtime.ts';
import type { MessagePage } from '@/server/types.ts';

export const GET = (req: Request, { params }: { params: Promise<{ id: string }> }) => guard(async () => {
  const t = getStore().thread((await params).id);
  if (!t) return notFound('Chat not found');
  const q = query(req);
  const total = t.messages.length;
  const limit = Math.min(num(q.get('limit'), 100), 500);
  const start = Math.max(0, Math.min(num(q.get('start'), total - limit), total));
  const page: MessagePage = { start, total, messages: t.messages.slice(start, start + limit) };
  return Response.json(page);
});
