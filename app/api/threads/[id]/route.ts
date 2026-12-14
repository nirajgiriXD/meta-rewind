import { getStore, guard, notFound } from '@/server/runtime.ts';

export const GET = (_req: Request, { params }: { params: Promise<{ id: string }> }) => guard(async () => {
  const t = getStore().thread((await params).id);
  return t ? Response.json(t.summary) : notFound('Chat not found');
});
