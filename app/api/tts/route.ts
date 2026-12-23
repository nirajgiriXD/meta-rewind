import { getStore, guard, query } from '@/server/runtime.ts';
import { load, speak, status, VOICES } from '@/server/tts.ts';
import { isNepali } from '@/server/nepali.ts';

/** Which language a chat is in, from up to 300 of its messages, spread over all of it. */
function langOf(id: string): 'ne' | 'en' {
  const texts = (getStore().thread(id)?.messages ?? []).flatMap((m) => (m.kind !== 'system' && m.text ? [m.text.slice(0, 500)] : []));
  const step = Math.max(1, texts.length / 300);
  const some = Array.from({ length: Math.min(300, texts.length) }, (_, i) => texts[Math.floor(i * step)]);
  return isNepali(some) ? 'ne' : 'en';
}

/**
 * The voices, and whether each set (Nepali, English) is ready. ?warm=ne,en starts loading those;
 * ?thread=<id> also says which language that chat is in.
 */
export const GET = (req: Request) =>
  guard(() => {
    const q = query(req);
    const warm = q.get('warm')?.split(',') ?? [];
    for (const lang of ['ne', 'en'] as const) if (warm.includes(lang)) load(lang).catch(() => {}); // the status says how it went
    const thread = q.get('thread');
    return Response.json({ engines: status(), voices: VOICES, ...(thread ? { lang: langOf(thread) } : {}) });
  });

/** Says a message out loud. Body: { text, voice }. WAV audio, or 204 when nothing can be said. */
export const POST = (req: Request) =>
  guard(async () => {
    const body = (await req.json().catch(() => null)) as { text?: unknown; voice?: unknown } | null;
    const text = typeof body?.text === 'string' ? body.text.slice(0, 5000) : '';
    const voice = typeof body?.voice === 'string' ? body.voice : '';
    if (!VOICES.some((v) => v.id === voice)) return Response.json({ error: 'Pick a voice' }, { status: 400 });
    const audio = await speak(text, voice, req.signal);
    if (!audio) return new Response(null, { status: 204 });
    return new Response(new Uint8Array(audio), { headers: { 'Content-Type': 'audio/wav', 'Cache-Control': 'no-store' } });
  });
