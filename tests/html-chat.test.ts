import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { resolveRel } from '../server/parse/dyi-html.ts';
import { parseHtmlThread } from '../server/parse/messages.ts';
import type { Source } from '../server/scan.ts';
import { FIXTURES } from './helpers.ts';

const src: Source = {
  id: 'html-chat',
  platform: 'facebook',
  format: 'html',
  root: path.join(FIXTURES, 'html-chat'),
  zone: { kind: 'fixed', offsetMin: 345 },
};

test('reads a chat page from an HTML export', () => {
  const t = parseHtmlThread(src, 'your_facebook_activity/messages/inbox/tripcrew_3001', ['message_1.html']);
  assert.equal(t.title, 'Trip Crew');
  // The last name is joined with "and".
  assert.deepEqual(t.participants, ['Alice Example', 'Bob Sample', 'Sam Owner']);
  // Undated header blocks are chat details, not messages; the group photo becomes the picture.
  assert.equal(t.photo?.url, '/media/html-chat/your_facebook_activity/messages/photos/crew.jpg');
  assert.deepEqual(t.messages.map((m) => m.sender), ['Alice Example', 'Sam Owner', 'Bob Sample']);
  const [first, unsent, last] = t.messages;
  assert.equal(first.text, 'Which train?');
  assert.equal(new Date(first.time).toISOString(), '2025-12-13T13:45:00.000Z');
  assert.equal(unsent.kind, 'unsent');
  assert.equal(last.reactions.length, 1);
  assert.deepEqual({ emoji: last.reactions[0].emoji, actor: last.reactions[0].actor }, { emoji: '❤', actor: 'Alice Example' });
});

test('reads links to files with a plain % in their name', () => {
  assert.equal(resolveRel(src, 'page.html', 'media/50% off.jpg'), 'media/50% off.jpg');
  assert.equal(resolveRel(src, 'page.html', './media/a%20b.jpg?x=1'), 'media/a b.jpg');
});
