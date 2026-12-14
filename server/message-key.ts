/** A short name for one message, used in links like /messenger/<chat>#m-1x2y3z4w5v6.
 *  It is made from the message's id, so a bookmarked link still finds the message after a restart.
 *  53 bits (cyrb53), so two messages in one chat practically never share a name. */
export function messageKey(id: string): string {
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < id.length; i++) {
    const c = id.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 2654435761);
    h2 = Math.imul(h2 ^ c, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36);
}

/** The message name in a link's #m-… part, or null. */
export const keyFromHash = (hash: string): string | null => /^#m-([0-9a-z]{1,12})$/.exec(hash)?.[1] ?? null;
