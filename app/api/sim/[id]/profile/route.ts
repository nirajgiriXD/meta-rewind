import { getStore, guard, notFound } from '@/server/runtime.ts';
import { profile } from '@/server/sim/simulator.ts';

/** How each person in the chat texts (measured), plus the AI's saved notes if any. */
export const GET = (_req: Request, { params }: { params: Promise<{ id: string }> }) => guard(async () => {
  const p = profile(getStore(), (await params).id);
  return p ? Response.json(p) : notFound('Chat not found');
});
