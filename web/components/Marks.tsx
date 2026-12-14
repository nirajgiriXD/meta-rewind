// Simple generic glyphs for each app (not the companies' logos).

import { useId } from 'react';

export function FacebookMark({ size = 24 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden>
      <circle cx="12" cy="12" r="12" fill="#0866ff" />
      <text x="12.6" y="18.6" textAnchor="middle" fontSize="17" fontWeight="700" fill="#fff" fontFamily="Helvetica, Arial, sans-serif">f</text>
    </svg>
  );
}

export function MessengerMark({ size = 24 }: { size?: number }) {
  const mm = useId();
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden>
      <defs>
        <linearGradient id={mm} x1="0" y1="1" x2="1" y2="0">
          <stop offset="0" stopColor="#0866ff" />
          <stop offset=".6" stopColor="#a033ff" />
          <stop offset="1" stopColor="#ff5c87" />
        </linearGradient>
      </defs>
      <path d="M12 2C6.4 2 2 6.1 2 11.6c0 2.9 1.2 5.4 3.1 7.1v3.3l3-1.7c1.2.3 2.5.5 3.9.5 5.6 0 10-4.1 10-9.6S17.6 2 12 2z" fill={`url(#${mm})`} />
      <path d="M6.5 14.2l3-4.7 2.4 1.9 3.6-1.9-3 4.7-2.4-1.9z" fill="#fff" />
    </svg>
  );
}

export function InstagramMark({ size = 24 }: { size?: number }) {
  const im = useId();
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden>
      <defs>
        <radialGradient id={im} cx="0.3" cy="1.05" r="1.2">
          <stop offset="0" stopColor="#fdd56b" />
          <stop offset=".3" stopColor="#fa7e1e" />
          <stop offset=".6" stopColor="#d62976" />
          <stop offset="1" stopColor="#4f5bd5" />
        </radialGradient>
      </defs>
      <rect x="1.5" y="1.5" width="21" height="21" rx="6" fill={`url(#${im})`} />
      <rect x="6" y="6" width="12" height="12" rx="3.6" fill="none" stroke="#fff" strokeWidth="1.8" />
      <circle cx="12" cy="12" r="2.9" fill="none" stroke="#fff" strokeWidth="1.8" />
      <circle cx="16.4" cy="7.6" r="0.9" fill="#fff" />
    </svg>
  );
}
