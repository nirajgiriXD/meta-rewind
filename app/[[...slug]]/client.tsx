'use client';

import dynamic from 'next/dynamic';

// The app reads the browser address, local storage and screen size from its first render,
// so it runs in the browser only.
const Root = dynamic(() => import('../../web/Root.tsx'), { ssr: false });

export function ClientApp() {
  return (
    <div id="root">
      <Root />
    </div>
  );
}
