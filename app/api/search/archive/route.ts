import { getStore, guard, query } from '@/server/runtime.ts';

export const GET = (req: Request) => guard(() => Response.json(getStore().searchArchive(query(req).get('q') ?? '')));
