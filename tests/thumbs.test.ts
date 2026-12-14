import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import sharp from 'sharp';

process.env.META_REWIND_DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'meta-rewind-thumbs-'));
const { thumbFor } = await import('../server/thumbs.ts');

test('makes a small copy whose short side is the asked size', async () => {
  const photo = path.join(process.env.META_REWIND_DATA!, 'photo.png');
  await sharp({ create: { width: 1200, height: 800, channels: 3, background: '#3366cc' } }).png().toFile(photo);
  const small = await thumbFor(photo, 320);
  const meta = await sharp(small).metadata();
  assert.equal(meta.format, 'webp');
  assert.equal(meta.height, 320);
  assert.equal(meta.width, 480);
  // Asking again returns the same saved file.
  assert.equal(await thumbFor(photo, 320), small);
});
