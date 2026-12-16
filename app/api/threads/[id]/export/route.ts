import fs from 'node:fs';
import { EXPORT_TYPES, exportChat, exportName, type ExportFormat } from '@/server/export.ts';
import { getStore, guard, mediaFileAt, mediaType, notFound, query } from '@/server/runtime.ts';
import { canThumb, thumbFor } from '@/server/thumbs.ts';
import type { MediaRef } from '@/server/types.ts';

// Bigger sound files and GIFs are only named in the HTML file, so it stays small enough to open.
const MAX_ORIGINAL = 10 * 1024 * 1024;

const dataUrl = async (file: string) => `data:${mediaType(file)};base64,${(await fs.promises.readFile(file)).toString('base64')}`;

/** Photos go in as medium-size copies; GIFs (which must keep moving) and voice messages as they are. */
async function embed(m: MediaRef): Promise<string | undefined> {
  if (m.kind === 'video' || m.kind === 'file') return undefined;
  const file = mediaFileAt(m.url, '/media/');
  if (!file) return undefined;
  try {
    if (m.kind === 'audio' || m.kind === 'gif') return fs.statSync(file).size <= MAX_ORIGINAL ? await dataUrl(file) : undefined;
    return canThumb(file) ? await dataUrl(await thumbFor(file, 640)) : undefined;
  } catch {
    return undefined; // not readable as a picture
  }
}

// The whole chat as one file: /api/threads/<id>/export?format=html|json|txt
export const GET = (req: Request, { params }: { params: Promise<{ id: string }> }) => guard(async () => {
  const store = getStore();
  const t = store.thread((await params).id);
  if (!t) return notFound('Chat not found');
  const format = query(req).get('format') ?? 'html';
  if (!Object.hasOwn(EXPORT_TYPES, format)) return Response.json({ error: 'Unknown format' }, { status: 400 });
  const me = new Set(store.owner().names.map((n) => n.toLowerCase()));
  const pieces = exportChat(t.summary, t.messages, format as ExportFormat, { isMe: (n) => me.has(n.toLowerCase()), embed });
  const enc = new TextEncoder();
  const body = new ReadableStream<Uint8Array>({
    async pull(c) {
      const { value, done } = await pieces.next();
      if (done) c.close();
      else c.enqueue(enc.encode(value));
    },
    async cancel() {
      await pieces.return(undefined);
    },
  });
  return new Response(body, {
    headers: {
      'Content-Type': EXPORT_TYPES[format as ExportFormat],
      'Content-Disposition': `attachment; filename="chat.${format}"; filename*=UTF-8''${encodeURIComponent(exportName(t.summary.title, format as ExportFormat))}`,
      'Cache-Control': 'no-store',
    },
  });
});
