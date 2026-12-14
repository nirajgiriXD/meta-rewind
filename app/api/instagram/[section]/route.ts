import { getStore, guard, notFound } from '@/server/runtime.ts';
import type { Store } from '@/server/store.ts';

const SECTIONS: Record<string, (s: Store) => unknown> = {
  profile: (s) => s.igProfile(),
  posts: (s) => s.igPosts(),
  stories: (s) => s.igStories(),
  followers: (s) => ({ followers: s.igFollowers(), following: s.igFollowing() }),
};

export const GET = (_req: Request, { params }: { params: Promise<{ section: string }> }) => guard(async () => {
  const read = SECTIONS[(await params).section];
  return read ? Response.json(read(getStore())) : notFound();
});
