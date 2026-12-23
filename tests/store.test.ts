import { before, test } from 'node:test';
import assert from 'node:assert/strict';
import { fixtureData } from './helpers.ts';

// The store reads META_REWIND_DATA when it is first imported, and day boundaries follow TZ.
process.env.TZ = 'UTC';
process.env.META_REWIND_DATA = fixtureData();
const { Store } = await import('../server/store.ts');
const { ChatCache } = await import('../server/chat-cache.ts');

let store: InstanceType<typeof Store>;
before(() => {
  store = new Store();
  store.load();
});

const chats = () => store.threadList('messenger').concat(store.threadList('instagram'));
const byTitle = (title: string) => {
  const s = chats().find((t) => t.title === title);
  assert.ok(s, `chat "${title}" exists`);
  return store.thread(s.id)!;
};

test('finds the three exports in JSON format', () => {
  assert.deepEqual(store.sources.map((s) => `${s.platform}/${s.format}`).sort(), ['facebook/json', 'instagram/json', 'messenger/json']);
});

test('knows who owns the archive without a header page', () => {
  const o = store.owner();
  assert.equal(o.displayName, 'Sam Owner');
  assert.equal(o.username, 'samowner');
  assert.ok(o.names.includes('Sam Owner'));
});

test('merges the Facebook and encrypted copies of the same chat', () => {
  const t = byTitle('Alice Example');
  assert.deepEqual([...t.summary.sources].sort(), ['e2ee', 'facebook']);
  // "Café tomorrow?" is in both exports but shows once, repaired.
  assert.deepEqual(t.messages.map((m) => m.text ?? m.kind), ['Café tomorrow? ☕', 'media', 'See you at the lake', 'Moved to the new app']);
});

test('hides "reacted to your message" notes that a bubble already shows', () => {
  for (const s of chats()) {
    for (const m of store.thread(s.id)!.messages) assert.doesNotMatch(m.text ?? '', /reacted .+ to your message/i);
  }
  assert.equal(byTitle('Cara Test').messages[0].reactions[0].emoji, '😂');
});

test('reads group chats, system notes and unsent messages', () => {
  const group = byTitle('Weekend Plans');
  assert.equal(group.summary.isGroup, true);
  assert.equal(group.messages.at(-1)!.kind, 'system');
  assert.equal(byTitle('Bob Sample').messages.at(-1)!.kind, 'unsent');
});

test('reads profiles, posts and people from JSON pages', () => {
  const fb = store.fbProfile();
  assert.equal(fb.name, 'Sam Owner');
  assert.ok(fb.intro.some((i) => i.text === 'Lives in Pokhara, Nepal'));
  assert.equal(store.igProfile().username, 'samowner');
  assert.deepEqual(store.fbPosts().map((p) => p.text), ['Sunset over Phewa', 'Hello from Pokhara 🏔']);
  assert.deepEqual(store.fbFriends().friends.map((f) => f.name), ['Alice Example', 'Bob Sample']);
  assert.deepEqual(store.igFollowers().map((f) => f.name), ['caratest']);
});

test('searches messages, posts and people', () => {
  assert.equal(store.search('lake').total, 1);
  const [hit] = store.search('lake').hits;
  assert.equal(store.search('lake', { sender: hit.message.sender }).total, 1);
  assert.equal(store.search('lake', { sender: 'Someone Else' }).total, 0);
  assert.deepEqual(store.searchArchive('pokhara').map((h) => h.kind), ['fb-post']);
  assert.deepEqual(store.searchArchive('bob').map((h) => h.kind), ['friend']);
});

test('counts chat activity', () => {
  const s = store.stats(null);
  const all = chats().flatMap((c) => store.thread(c.id)!.messages).filter((m) => m.kind !== 'system');
  assert.equal(s.totals.messages, all.length);
  assert.equal(s.totals.sent + s.totals.received, s.totals.messages);
  assert.equal(s.topChats[0].title, 'Alice Example');
});

test('finds memories for a day in any year', () => {
  const m = store.memories(12, 14);
  assert.ok(m.some((x) => x.kind === 'friend' && x.who === 'Bob Sample'));
  assert.ok(m.some((x) => x.kind === 'post'));
});

test('reuses saved chats until their files change', () => {
  const cache = new ChatCache();
  const src = store.sources.find((s) => s.platform === 'messenger')!;
  let parsed = 0;
  cache.get(src, ['AliceExample_1.json'], () => (parsed++, null));
  assert.equal(parsed, 0, 'the first load already saved this chat');
  assert.equal(cache.hits, 1);
});
