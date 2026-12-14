import { createContext, useContext } from 'react';
import type { Overview } from '../server/types.ts';

export const OverviewContext = createContext<Overview | null>(null);

export function useOverview(): Overview {
  const o = useContext(OverviewContext);
  if (!o) throw new Error('Overview not loaded');
  return o;
}

export function useIsMe(): (name: string) => boolean {
  const o = useOverview();
  const set = new Set(o.owner.names.map((n) => n.toLowerCase()));
  return (name: string) => set.has(name.toLowerCase());
}
