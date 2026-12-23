import { guard } from '@/server/runtime.ts';
import { load, speak, status, VOICES } from '@/server/tts.ts';

/** The voices, and whether the voice model is ready. ?warm=1 starts loading it. */
export const GET = (req: Request) =>
  guard(() => {
    if (new URL(req.url).searchParams.has('warm')) load().catch(() => {}); // the status says how it went
    return Response.json({ ...status(), voices: VOICES });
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
