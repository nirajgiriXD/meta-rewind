import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// Small made-up exports for the ways chats, pages and dates can go wrong.
process.env.TZ = 'UTC';
const DATA = (process.env.META_REWIND_DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'meta-rewind-test-')));
const put = (rel: string, value: unknown) => {
  const file = path.join(DATA, rel);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, typeof value === 'string' ? value : JSON.stringify(value));
};
const INBOX = 'your_facebook_activity/messages/inbox';
const ME = 'Sam Owner';
const chat = (title: string, people: string[], ...msgs: [sender: string, time: string, content: string][]) => ({
  title,
  participants: people.map((name) => ({ name })),
  messages: msgs.map(([sender_name, time, content]) => ({ sender_name, timestamp_ms: Date.parse(time), content })),
});

const PROFILE = 'personal_information/profile_information/profile_information.json';
put(`facebook-a/${PROFILE}`, {
  profile_v2: { name: { full_name: ME }, emails: { emails: ['a@example.com', 'b@example.com'], previous_emails: [] }, current_city: { name: 'Pokhara' } },
});
// Two different people who both closed their accounts.
put(`facebook-a/${INBOX}/facebookuser_1/message_1.json`, chat('Facebook user', ['Facebook user', ME], ['Facebook user', '2024-01-01T10:00Z', 'needle one']));
put(`facebook-a/${INBOX}/facebookuser_2/message_1.json`, chat('Facebook user', ['Facebook user', ME], ['Facebook user', '2025-06-01T10:00Z', 'needle two']));
// The same group in two exports: renamed, and with one more person in the second.
put(`facebook-a/${INBOX}/trip_3/message_1.json`, chat('Trip', ['Ann', 'Bo', ME], ['Ann', '2024-02-01T10:00Z', 'old needle']));
put(`facebook-b/${INBOX}/trip_3/message_1.json`, chat('Trip 2026', ['Ann', 'Bo', 'Cy', ME], ['Cy', '2026-02-01T10:00Z', 'new needle']));
put(`facebook-b/${INBOX}/ann_4/message_1.json`, chat('Ann', ['Ann', ME], ['Ann', '2024-03-01T10:00Z', 'I turned off my phone'], [ME, '2024-03-01T10:05Z', 'You turned on disappearing messages.']));
// Two groups with the same name but other people, in one export.
put(`facebook-b/${INBOX}/family_5/message_1.json`, chat('Family', ['Dad', 'Mum', ME], ['Dad', '2024-04-01T10:00Z', 'dinner?'], ['Dad', '2024-04-01T10:01Z', 'I missed a call from mum'], ['Dad', '2024-04-01T10:02Z', 'Dad missed your call.']));
put(`facebook-b/${INBOX}/family_6/message_1.json`, chat('Family', ['Uncle', 'Aunt', ME], ['Aunt', '2024-04-02T10:00Z', 'hello']));
// Two groups with the same people but other names, in one export.
put(`facebook-b/${INBOX}/lunch_7/message_1.json`, chat('Lunch', ['Eve', 'Flo', ME], ['Eve', '2024-05-01T10:00Z', 'noodles']));
put(`facebook-b/${INBOX}/work_8/message_1.json`, chat('Work', ['Flo', 'Eve', ME], ['Flo', '2024-05-02T10:00Z', 'report']));
// Reactions are saved on the message, and again as a line of their own.
const liked = chat('Gia', ['Gia', ME], [ME, '2024-06-01T10:00Z', 'made it home'], ['Gia', '2024-06-01T10:01Z', 'Liked a message'], ['Gia', '2024-06-01T10:02Z', 'Gia reacted 😂 to a message'], ['Gia', '2024-06-01T10:03Z', 'I liked a message']);
put(`facebook-b/${INBOX}/gia_9/message_1.json`, { ...liked, messages: liked.messages.map((m, i) => (i ? m : { ...m, reactions: [{ reaction: '❤', actor: 'Gia' }] })) });
// Files that were cut off while unzipping.
put('facebook-b/your_facebook_activity/posts/your_posts_2.json', '[{"timestamp": 17');
put('facebook-b/your_facebook_activity/posts/album/1.json', '{"name": "Cut');
put('facebook-b/your_facebook_activity/posts/album/0.json', {
  name: 'Mobile uploads',
  photos: [{ uri: 'a.jpg', creation_timestamp: 1700000000 }, { uri: 'b.jpg', creation_timestamp: 1700000001 }],
});
put('facebook-b/your_facebook_activity/posts/your_posts_1.json', [
  { timestamp: 1700000000, title: 'Sam shared a photo.', attachments: [{ data: [{ media: { uri: 'c.jpg', creation_timestamp: 1500000000, title: 'Holiday' } }] }] },
]);

const { Store } = await import('../server/store.ts');
const { sendFile } = await import('../server/runtime.ts');
const store = new Store();
store.load();
const chats = store.threadList('messenger');

test('keeps chats with different closed accounts apart', () => {
  assert.equal(chats.filter((t) => t.title === 'Facebook user').length, 2);
});

test('joins one group from two exports, even when it changed', () => {
  const group = chats.filter((t) => t.isGroup && t.title.startsWith('Trip'));
  assert.equal(group.length, 1);
  assert.equal(group[0].messageCount, 2);
  assert.ok(group[0].participants.includes('Cy'));
  assert.equal(new Set(store.thread(group[0].id)!.messages.map((m) => m.id)).size, 2, 'each message has its own id');
});

test('keeps two groups with the same name apart', () => {
  assert.equal(chats.filter((t) => t.title === 'Family').length, 2);
});

test('keeps two groups of the same people apart', () => {
  assert.deepEqual(['Lunch', 'Work'].map((n) => chats.find((t) => t.title === n)?.messageCount), [1, 1]);
});

test('tells a typed sentence about a call from a note about one', () => {
  const t = chats.find((c) => c.participants.includes('Dad'))!;
  assert.deepEqual(store.thread(t.id)!.messages.map((m) => m.kind), ['text', 'text', 'call']);
});

test('does not take a friend for the owner when they are in every chat', () => {
  const s = new Store();
  const root = path.join(DATA, 'e2ee');
  put('e2ee/Ann Lee_1.json', { threadName: 'Ann Lee_1', participants: ['Ann Lee', ME], messages: [] });
  put('e2ee/Trip_2.json', { threadName: 'Trip_2', participants: ['Ann Lee', 'Bo', ME], messages: [] });
  s.sources = [{ id: 'm', platform: 'messenger', format: 'json', root, zone: { kind: 'fixed', offsetMin: 0 } }];
  (s as unknown as { detectOwner(): void }).detectOwner();
  assert.deepEqual([...s.ownerNames], [ME]);
});

test('keeps the newest search hits of all chats', () => {
  const { total, hits } = store.search('needle', { limit: 2 });
  assert.equal(total, 4);
  assert.deepEqual(hits.map((h) => h.message.text), ['new needle', 'needle two']);
});

test('tells a typed sentence from a note about chat settings', () => {
  const t = store.thread(chats.find((c) => c.title === 'Ann')!.id)!;
  assert.deepEqual(t.messages.map((m) => m.kind), ['text', 'system']);
});

test('hides a line about a like that the message already shows', () => {
  const t = store.thread(chats.find((c) => c.title === 'Gia')!.id)!;
  assert.deepEqual(t.messages.map((m) => [m.kind, m.text]), [
    ['text', 'made it home'],
    ['system', 'Gia reacted 😂 to a message'], // no such reaction on a message: kept as a note
    ['text', 'I liked a message'], // typed by a person
  ]);
});

test('reads the name from a profile that also holds lists', () => {
  assert.equal(store.owner().displayName, ME);
  assert.ok(store.fbProfile().intro.some((i) => i.text === 'Lives in Pokhara'));
});

test('uses the real name of an album and the post’s own date and title', () => {
  assert.deepEqual(store.fbAlbums().map((a) => [a.name, a.count]), [['Mobile uploads', 2]]);
  const [post] = store.fbPosts();
  assert.equal(post.time, 1700000000000);
  assert.equal(post.title, 'Sam shared a photo.');
});

test('puts memories in the year of the app they came from', () => {
  // 1 January at 00:30 in Nepal is still the old year in UTC.
  const s = new Store();
  s.sources = [
    { id: 'i', platform: 'instagram', format: 'json', root: DATA, zone: { kind: 'fixed', offsetMin: 345 } },
  ];
  s.igPosts = () => [{ id: 'p', time: Date.parse('2024-12-31T18:45Z'), media: [], fields: [] }];
  s.igStories = () => [];
  s.igFollowers = () => [];
  assert.deepEqual(s.memories(1, 1).map((m) => m.year), [2025]);
  // Instagram prints US Pacific time for everyone: Facebook's zone is the owner's.
  s.sources = [
    { id: 'i', platform: 'instagram', format: 'html', root: DATA, zone: { kind: 'iana', name: 'America/Los_Angeles' } },
    { id: 'f', platform: 'facebook', format: 'html', root: DATA, zone: { kind: 'fixed', offsetMin: 345 } },
  ];
  s.fbPosts = s.fbAlbums = () => [];
  s.fbFriends = () => ({ friends: [], requestsSent: [], requestsReceived: [], removed: [], rejected: [] }) as never;
  assert.deepEqual(s.memories(1, 1).map((m) => m.year), [2025]);
});

test('does not let a file from someone else run scripts', () => {
  put('x/page.html', '<script>1</script>');
  put('x/pic.jpg', 'x');
  const get = (f: string) => sendFile(new Request('http://localhost/'), path.join(DATA, 'x', f), 1).headers;
  assert.match(get('page.html').get('content-security-policy') ?? '', /^sandbox; default-src 'none'/);
  assert.equal(get('pic.jpg').get('content-security-policy'), null);
  assert.equal(get('pic.jpg').get('x-content-type-options'), 'nosniff');
});
