import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const FIXTURES = path.resolve(import.meta.dirname, 'fixtures');

/** A fresh copy of the fake exports in a temporary folder, so tests never write into the
 *  repository (the app keeps its cache inside the data folder). */
export function fixtureData(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'meta-rewind-test-'));
  for (const name of fs.readdirSync(FIXTURES)) {
    if (/^(facebook|messenger|instagram)-/.test(name)) fs.cpSync(path.join(FIXTURES, name), path.join(dir, name), { recursive: true });
  }
  return dir;
}
