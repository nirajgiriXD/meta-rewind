import { guard } from '@/server/runtime.ts';
import { cleanSim, readSim, writeSim } from '@/server/saved.ts';

type Ctx = { params: Promise<{ id: string }> };

/** The AI chat conversation for this chat, or null when there is none. */
export const GET = (_req: Request, { params }: Ctx) => guard(async () => Response.json(readSim((await params).id)));

/** Replaces it. Body: { as: string[], messages: SimMessage[] }; empty takes it away. */
export const PUT = (req: Request, { params }: Ctx) =>
  guard(async () => {
    const body: unknown = await req.json().catch(() => null);
    if (!body || typeof body !== 'object') return Response.json({ error: 'Expected a JSON object' }, { status: 400 });
    writeSim((await params).id, cleanSim(body));
    return Response.json({ ok: true });
  });
