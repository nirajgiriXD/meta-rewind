import { getStore, guard, num, query } from '@/server/runtime.ts';

export const GET = (req: Request, { params }: { params: Promise<{ id: string }> }) => guard(async () => {
  const { id } = await params;
  const store = getStore();
  const index = store.indexAt(id, num(query(req).get('time'), 0));
  return Response.json({ index, time: store.thread(id)?.messages[index]?.time ?? null });
});
