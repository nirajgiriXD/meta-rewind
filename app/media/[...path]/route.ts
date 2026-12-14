import { mediaFile, sendFile } from '@/server/runtime.ts';

// Files from inside the exports. Only files under a known export are served.
export function GET(req: Request) {
  const file = mediaFile(req, '/media/');
  return file ? sendFile(req, file, 7 * 86400) : new Response(null, { status: 404 });
}
