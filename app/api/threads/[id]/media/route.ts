import { getStore, guard } from '@/server/runtime.ts';

export const GET = (_req: Request, { params }: { params: Promise<{ id: string }> }) => guard(async () =>
  Response.json(getStore().threadMedia((await params).id)));
