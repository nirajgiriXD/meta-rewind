import { test } from 'node:test';
import assert from 'node:assert/strict';
import { refusal } from '../server/same-site.ts';

const ok = (method: string, h: Record<string, string>) => refusal(method, new Headers(h)) === null;

test('answers only at this computer’s own names', () => {
  assert.ok(ok('GET', { host: '127.0.0.1:5173' }));
  assert.ok(ok('GET', { host: 'localhost:5173' }));
  assert.ok(ok('GET', { host: '[::1]:5173' }));
  // A website whose name was pointed at 127.0.0.1.
  assert.ok(!ok('GET', { host: 'evil.example:5173' }));
  assert.ok(!ok('GET', { host: 'localhost.evil.example' }));
  assert.ok(!ok('GET', {}));
});

test('takes changes only from its own page', () => {
  const host = '127.0.0.1:5173';
  assert.ok(ok('POST', { host, origin: 'http://127.0.0.1:5173' }));
  assert.ok(ok('POST', { host }), 'curl sends no origin');
  assert.ok(!ok('POST', { host, origin: 'https://evil.example' }));
  assert.ok(!ok('PUT', { host, origin: 'http://127.0.0.1:3000' }), 'another app on this computer');
  assert.ok(!ok('POST', { host, origin: 'null' }), 'a sandboxed page');
});
