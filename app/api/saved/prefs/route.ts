import { guard } from '@/server/runtime.ts';
import { readPrefs, writePrefs, type Prefs } from '@/server/saved.ts';

/** The app's settings, such as the theme and the chat you last opened. */
export const GET = () => guard(() => Response.json(readPrefs()));

/** Changes some settings. Body: { key: value }; a null value takes the key away. */
export const PATCH = (req: Request) =>
  guard(async () => {
    const body = (await req.json().catch(() => null)) as Prefs | null;
    if (!body || typeof body !== 'object' || Array.isArray(body)) return Response.json({ error: 'Expected a JSON object' }, { status: 400 });
    const patch = Object.fromEntries(Object.entries(body).filter(([k]) => /^[\w.:-]{1,100}$/.test(k)).slice(0, 50));
    if (JSON.stringify(patch).length > 100_000) return Response.json({ error: 'Too big' }, { status: 413 });
    writePrefs(patch);
    return Response.json({ ok: true });
  });
