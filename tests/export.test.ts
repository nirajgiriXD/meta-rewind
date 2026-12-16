import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { MediaRef, Message, ThreadSummary } from '../server/types.ts';
import { exportChat, exportName, type ExportFormat } from '../server/export.ts';

const at = (day: number, hour: number) => new Date(2021, 2, day, hour, 45).getTime();
const photo: MediaRef = { url: '/media/facebook-sam/messages/my%20photo.jpg', kind: 'image', name: 'my photo.jpg' };
const msg = (m: Partial<Message>): Message => ({ id: 'x', sender: 'Alice Example', time: at(4, 15), media: [], reactions: [], kind: 'text', source: 'facebook', ...m });
const messages = [
  msg({ text: 'hello & <script>alert(1)</script> https://example.com/a?b=1&c=2', reactions: [{ emoji: '👍', actor: 'Sam' }] }),
  msg({ sender: 'Sam', kind: 'media', media: [photo] }),
  msg({ time: at(5, 9), kind: 'system', text: 'Alice named the group "<b>"' }),
  msg({ time: at(5, 10), kind: 'unsent' }),
  msg({ time: at(5, 11), kind: 'link', share: { title: '<i>x</i>', url: 'javascript:alert(1)' } }),
];
const thread: ThreadSummary = { id: 't', app: 'messenger', title: 'Trip <crew>', participants: ['Alice Example', 'Sam'], isGroup: false, folder: 'inbox', sources: ['facebook'], messageCount: messages.length, firstTime: at(4, 15), lastTime: at(5, 11), mediaCount: 1 };

async function write(format: ExportFormat, list = messages, src?: string) {
  let out = '';
  for await (const piece of exportChat({ ...thread, messageCount: list.length }, list, format, { isMe: (n) => n === 'Sam', embed: async () => src })) out += piece;
  return out;
}

test('JSON holds every message and says where photos are in data/', async () => {
  const out = JSON.parse(await write('json'));
  assert.equal(out.chat, 'Trip <crew>');
  assert.equal(out.messages.length, messages.length);
  assert.equal(out.messages[0].text, messages[0].text);
  assert.equal(Date.parse(out.messages[0].time), messages[0].time);
  assert.deepEqual(out.messages[1].media, [{ kind: 'image', name: 'my photo.jpg', path: 'facebook-sam/messages/my photo.jpg' }]);
});

test('long chats lose nothing between pieces, and keep their order', async () => {
  const many = Array.from({ length: 1001 }, (_, i) => msg({ text: `n${i}`, time: at(4, 1) + i * 60_000 }));
  const want = many.map((m) => m.text);
  assert.deepEqual(JSON.parse(await write('json', many)).messages.map((m: Message) => m.text), want);
  assert.deepEqual((await write('txt', many)).match(/\bn\d+$/gm), want);
  assert.deepEqual([...(await write('html', many)).matchAll(/<div class="b">(n\d+)</g)].map((m) => m[1]), want);
});

test('an empty chat is still a whole file', async () => {
  assert.deepEqual(JSON.parse(await write('json', [])).messages, []);
  assert.ok((await write('html', [])).endsWith('</html>\n'));
});

test('plain text has a heading per day, and who said what', async () => {
  const out = await write('txt');
  assert.equal(out.match(/^--- .+ ---$/gm)?.length, 2);
  for (const s of ['Alice Example: hello &', '(👍 Sam)', 'Sam: [Photo] facebook-sam/messages/my photo.jpg', '* Alice named the group', 'Alice Example: Unsent a message']) assert.ok(out.includes(s), s);
});

test('HTML cannot run anything written in a chat', async () => {
  const out = await write('html');
  assert.ok(!/<script|<b>|<i>|<crew>|href="javascript:/.test(out));
  assert.ok(out.includes('<a href="https://example.com/a?b=1&amp;c=2">'));
  assert.equal(out.match(/<section>/g)?.length, out.match(/<\/section>/g)?.length);
});

test('HTML holds photos inside it, and names the ones it could not get', async () => {
  assert.ok((await write('html', messages, 'data:image/webp;base64,AAAA')).includes('src="data:image/webp;base64,AAAA"'));
  const without = await write('html');
  assert.ok(!without.includes('<img'));
  assert.ok(without.includes('Photo: facebook-sam/messages/my photo.jpg'));
});

test('names the file after the chat', () => {
  assert.equal(exportName('Trip crew / ..\\2021', 'html'), 'Trip-crew-2021.html');
  assert.equal(exportName('आलिस', 'json'), 'आलिस.json');
  assert.equal(exportName('🎉', 'txt'), 'chat.txt');
});
