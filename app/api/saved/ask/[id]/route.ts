import { guard } from '@/server/runtime.ts';
import { cleanAsk, readAsk, writeAsk } from '@/server/saved.ts';

type Ctx = { params: Promise<{ id: string }> };

/** The questions asked about this chat, oldest first. */
export const GET = (_req: Request, { params }: Ctx) => guard(async () => Response.json(readAsk((await params).id)));

/** Replaces them. Body: SavedAsk[] */
export const PUT = (req: Request, { params }: Ctx) =>
  guard(async () => {
    const body: unknown = await req.json().catch(() => null);
    if (!Array.isArray(body)) return Response.json({ error: 'Expected a list' }, { status: 400 });
    writeAsk((await params).id, cleanAsk(body));
    return Response.json({ ok: true });
  });
