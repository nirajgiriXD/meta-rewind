import { mediaFile, query, sendFile } from '@/server/runtime.ts';
import { canThumb, THUMB_SIZES, thumbFor } from '@/server/thumbs.ts';

// Same files, made small: /thumb/<export>/<path>?w=160|320|640
export async function GET(req: Request) {
  const file = mediaFile(req, '/thumb/');
  if (!file || !canThumb(file)) return new Response(null, { status: 404 });
  const asked = Number(query(req).get('w'));
  const w = THUMB_SIZES.find((s) => s >= asked) ?? 320;
  try {
    return sendFile(req, await thumbFor(file, w), 30 * 86400);
  } catch {
    return new Response(null, { status: 415 });
  }
}
