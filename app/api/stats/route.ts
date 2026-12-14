import { getStore, guard, query } from '@/server/runtime.ts';

export const GET = (req: Request) => guard(() => {
  const y = Number(query(req).get('year'));
  return Response.json(getStore().stats(Number.isInteger(y) && y > 1900 ? y : null));
});
