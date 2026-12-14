import { getStore, guard } from '@/server/runtime.ts';

export const GET = () => guard(() => Response.json(getStore().overview()));
