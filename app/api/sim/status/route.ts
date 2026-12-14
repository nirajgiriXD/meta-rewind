import { status } from '@/server/sim/llm.ts';

/** Which local AI the simulator would use, and whether it answers. */
export const GET = async () => Response.json(await status());
