import { getStore, guard, notFound, num, query } from '@/server/runtime.ts';

export const GET = (req: Request) => guard(() => {
  const q = query(req);
  const data = getStore().browsePage(q.get('path') ?? '', num(q.get('offset'), 0), Math.min(num(q.get('limit'), 50), 500), q.get('q') ?? undefined);
  return data ? Response.json(data) : notFound('Page not found');
});
