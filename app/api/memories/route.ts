import { getStore, guard, num, query } from '@/server/runtime.ts';

export const GET = (req: Request) => guard(() => {
  const q = query(req);
  const now = new Date();
  return Response.json(getStore().memories(num(q.get('month'), now.getMonth() + 1), num(q.get('day'), now.getDate())));
});
