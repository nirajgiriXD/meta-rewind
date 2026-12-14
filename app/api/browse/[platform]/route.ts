import { getStore, guard, notFound } from '@/server/runtime.ts';

// Every other page in an export.
export const GET = (_req: Request, { params }: { params: Promise<{ platform: string }> }) => guard(async () => {
  const p = (await params).platform;
  if (p !== 'facebook' && p !== 'instagram' && p !== 'messenger') return notFound();
  return Response.json(getStore().browseTree(p));
});
