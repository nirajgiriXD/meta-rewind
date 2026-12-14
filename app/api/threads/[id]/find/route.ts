import { getStore, guard, notFound, query } from '@/server/runtime.ts';
import { messageKey } from '@/server/message-key.ts';

/** Where a linked message (#m-…) is in its chat. */
export const GET = (req: Request, { params }: { params: Promise<{ id: string }> }) => guard(async () => {
  const { id } = await params;
  const thread = getStore().thread(id);
  if (!thread) return notFound('No such chat');
  const key = query(req).get('m') ?? '';
  const index = thread.messages.findIndex((m) => messageKey(m.id) === key);
  return index < 0 ? notFound('That message is not in this chat') : Response.json({ index });
});
