import { getStore, guard, notFound } from '@/server/runtime.ts';
import type { Store } from '@/server/store.ts';

const SECTIONS: Record<string, (s: Store) => unknown> = {
  profile: (s) => s.fbProfile(),
  posts: (s) => s.fbPosts(),
  albums: (s) => s.fbAlbums(),
  friends: (s) => s.fbFriends(),
};

export const GET = (_req: Request, { params }: { params: Promise<{ section: string }> }) => guard(async () => {
  const read = SECTIONS[(await params).section];
  return read ? Response.json(read(getStore())) : notFound();
});
