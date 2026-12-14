import crypto from 'node:crypto';

/** Meta's JSON exports write UTF-8 bytes as \u00XX escapes ("Ã©" instead of "é").
 *  Re-read such strings as UTF-8. Strings that are already correct are left alone. */
export function fixMojibake(s: string): string {
  if (!s || !/[\u0080-ÿ]/.test(s) || /[^\u0000-ÿ]/.test(s)) return s;
  const out = Buffer.from(s, 'latin1').toString('utf8');
  return out.includes('�') ? s : out;
}

/** Compare names loosely: case, spacing and punctuation do not matter. */
export function normName(s: string): string {
  return s.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
}

export function shortId(key: string): string {
  return crypto.createHash('sha1').update(key).digest('base64url').slice(0, 12);
}

export function humanize(file: string): string {
  const base = file.replace(/\.(html?|json)$/i, '').replace(/_/g, ' ').replace(/\s+/g, ' ').trim();
  return base.charAt(0).toUpperCase() + base.slice(1);
}
