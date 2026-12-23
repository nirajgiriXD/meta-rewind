import type { Metadata, Viewport } from 'next';
import type { ReactNode } from 'react';
import { readPrefs } from '../server/saved.ts';
import '../web/styles/base.css';

export const metadata: Metadata = {
  title: 'Meta Rewind',
  description: 'Revisit every connection, conversation, and memory.',
};

export const viewport: Viewport = { width: 'device-width', initialScale: 1 };

// Read the settings on every visit: they change as you use the app.
export const dynamic = 'force-dynamic';

function prefs(): Record<string, unknown> {
  try {
    return readPrefs();
  } catch (e) {
    console.error('Could not read the app database:', e);
    return {};
  }
}

// The page arrives with your settings (web/saved.ts reads them), and picks light or dark
// before the first paint, so it does not flash. Older versions kept the theme in the browser.
function boot(p: Record<string, unknown>) {
  const data = JSON.stringify(p).replace(/</g, '\\u003c');
  return `window.__META_REWIND_PREFS__ = ${data};
try {
  var c = window.__META_REWIND_PREFS__.theme || localStorage.getItem('meta-rewind-theme');
  var dark = c === 'dark' || (c !== 'light' && matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
} catch (e) {}`;
}

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    // The theme script sets data-theme before React loads, so the server copy differs on purpose.
    <html lang="en" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: boot(prefs()) }} />
      </head>
      <body>{children}</body>
    </html>
  );
}
