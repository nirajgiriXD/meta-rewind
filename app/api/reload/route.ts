import { guard, reloadStore } from '@/server/runtime.ts';

export const POST = () => guard(() => {
  reloadStore();
  return Response.json({ ok: true });
});
