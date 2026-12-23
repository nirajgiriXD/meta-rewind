// The app has no login: being reachable only from this computer is what keeps the chats
// private. Any website open in the browser can still try to talk to 127.0.0.1, so requests
// that did not come from the app's own page are refused (proxy.ts calls this for each one).

const LOCAL = /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/i;

/** Why a request must be refused, or null when it is fine. */
export function refusal(method: string, headers: Headers): string | null {
  // A website can point its own name at 127.0.0.1 and then read everything as "its own" server.
  // The Host header still carries that name.
  const host = headers.get('host') ?? '';
  if (!LOCAL.test(host)) return 'Open Meta Rewind at localhost or 127.0.0.1.';
  if (method === 'GET' || method === 'HEAD') return null; // the browser hides these answers from other sites
  const origin = headers.get('origin');
  if (origin === null) return null; // not a browser, such as curl
  try {
    if (new URL(origin).host === host.toLowerCase()) return null;
  } catch { /* "null": a sandboxed page or a file */ }
  return 'Requests from other websites are not allowed.';
}
