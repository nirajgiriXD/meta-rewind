import { appOf, getStore, guard, num, query } from '@/server/runtime.ts';

export const GET = (req: Request) => guard(() => {
  const q = query(req);
  return Response.json(getStore().search(q.get('q') ?? '', {
    threadId: q.get('thread') ?? undefined,
    app: q.get('app') ? appOf(q.get('app')) : undefined,
    limit: num(q.get('limit'), 200),
  }));
});
