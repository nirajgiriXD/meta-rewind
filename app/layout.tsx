import type { Metadata, Viewport } from 'next';
import type { ReactNode } from 'react';
import '../web/styles/base.css';

export const metadata: Metadata = {
  title: 'Meta Rewind',
  description: 'Revisit every connection, conversation, and memory.',
};

export const viewport: Viewport = { width: 'device-width', initialScale: 1 };

// Pick light or dark before the first paint, so the page does not flash.
const pickTheme = `try {
  var c = localStorage.getItem('meta-rewind-theme');
  var dark = c === 'dark' || (c !== 'light' && matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
} catch (e) {}`;

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    // The theme script sets data-theme before React loads, so the server copy differs on purpose.
    <html lang="en" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: pickTheme }} />
      </head>
      <body>{children}</body>
    </html>
  );
}
