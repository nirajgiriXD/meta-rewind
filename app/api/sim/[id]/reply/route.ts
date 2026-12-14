import { getStore } from '@/server/runtime.ts';
import { eventStream, reply } from '@/server/sim/simulator.ts';
import type { SimMessage } from '@/server/sim/types.ts';

/** The next simulated message(s), streamed as they are written. Body: { as?: string[], transcript: SimMessage[] } */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  let body: { as?: unknown; transcript?: unknown };
  try {
    body = await req.json();
  } catch {
    return Response.json({ error: 'Expected a JSON body' }, { status: 400 });
  }
  const as = Array.isArray(body.as) ? body.as.filter((x): x is string => typeof x === 'string') : undefined;
  const transcript = (Array.isArray(body.transcript) ? body.transcript : [])
    .filter((x): x is SimMessage => !!x && typeof x.sender === 'string' && typeof x.text === 'string')
    .map((x) => ({ sender: x.sender, text: x.text.slice(0, 4000), time: Number(x.time) || 0 }));
  return eventStream(reply(getStore(), id, { as, transcript }, req.signal));
}
