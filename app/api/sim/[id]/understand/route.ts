import { getStore } from '@/server/runtime.ts';
import { eventStream, understand } from '@/server/sim/simulator.ts';

/** The local AI reads the chat and writes notes about each person. Streams progress. */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  return eventStream(understand(getStore(), (await params).id, req.signal));
}
