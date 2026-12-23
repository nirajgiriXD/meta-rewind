import { useLayoutEffect, useRef, type RefObject } from 'react';

/** A side pane of the chat app whose width can be dragged. */
export type Pane = 'list' | 'panel';

const LIMITS: Record<Pane, { min: number; max: number; base: number }> = {
  list: { min: 240, max: 560, base: 360 },
  panel: { min: 280, max: 640, base: 340 },
};
/** The chat in the middle never gets narrower than this. */
const CHAT_MIN = 360;
const store = (pane: Pane) => `chat-pane-w:${pane}`;
const cssVar = (pane: Pane) => `--${pane}-w`;

function saved(pane: Pane): number | null {
  const n = Number(localStorage.getItem(store(pane)));
  return n > 0 ? n : null;
}

/** Puts the saved pane widths on the chat app once it is on screen. */
export function usePaneWidths(app: RefObject<HTMLElement | null>) {
  useLayoutEffect(() => {
    const el = app.current;
    if (!el) return;
    for (const pane of ['list', 'panel'] as const) {
      const w = saved(pane);
      if (w) el.style.setProperty(cssVar(pane), `${w}px`);
    }
  }, [app]);
}

/**
 * A thin bar on the edge of a side pane. Drag it, or use the arrow keys, to change the pane's
 * width; double-click it to go back to the usual width. The width is written straight to a CSS
 * variable on the chat app, so the chat is not re-rendered while dragging, and kept for next time.
 */
export function PaneResizer({ pane, app }: { pane: Pane; app: RefObject<HTMLElement | null> }) {
  const bar = useRef<HTMLDivElement>(null);
  const { min, base } = LIMITS[pane];
  const other: Pane = pane === 'list' ? 'panel' : 'list';

  const current = () => {
    const el = app.current;
    const v = el && parseFloat(getComputedStyle(el).getPropertyValue(cssVar(pane)));
    return v || base;
  };
  const apply = (w: number, keep: boolean) => {
    const el = app.current;
    if (!el) return;
    // Leave room for the chat and for the other side pane, if it is open.
    const otherW = pane === 'list' && !el.classList.contains('with-panel') ? 0 : parseFloat(getComputedStyle(el).getPropertyValue(cssVar(other))) || LIMITS[other].base;
    const max = Math.max(min, Math.min(LIMITS[pane].max, el.clientWidth - otherW - CHAT_MIN));
    const width = Math.round(Math.min(max, Math.max(min, w)));
    el.style.setProperty(cssVar(pane), `${width}px`);
    bar.current?.setAttribute('aria-valuenow', String(width));
    if (keep) localStorage.setItem(store(pane), String(width));
  };

  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    const target = e.currentTarget;
    target.setPointerCapture(e.pointerId);
    const startX = e.clientX;
    const startW = current();
    // The list grows to the right; a panel on the right grows to the left.
    const dir = pane === 'list' ? 1 : -1;
    let last = startW;
    app.current?.classList.add('resizing');
    const move = (ev: PointerEvent) => {
      last = startW + (ev.clientX - startX) * dir;
      apply(last, false);
    };
    const up = () => {
      apply(last, true);
      app.current?.classList.remove('resizing');
      target.removeEventListener('pointermove', move);
      target.removeEventListener('pointerup', up);
      target.removeEventListener('pointercancel', up);
    };
    target.addEventListener('pointermove', move);
    target.addEventListener('pointerup', up);
    target.addEventListener('pointercancel', up);
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    const step = e.shiftKey ? 64 : 16;
    const dir = pane === 'list' ? 1 : -1;
    if (e.key === 'ArrowRight') apply(current() + step * dir, true);
    else if (e.key === 'ArrowLeft') apply(current() - step * dir, true);
    else if (e.key === 'Home') apply(min, true);
    else if (e.key === 'End') apply(LIMITS[pane].max, true);
    else return;
    e.preventDefault();
  };

  const reset = () => {
    app.current?.style.removeProperty(cssVar(pane));
    localStorage.removeItem(store(pane));
    bar.current?.setAttribute('aria-valuenow', String(base));
  };

  return (
    <div
      ref={bar}
      className={`pane-resizer pane-resizer-${pane}`}
      role="separator"
      aria-orientation="vertical"
      aria-label={pane === 'list' ? 'Resize chat list' : 'Resize side panel'}
      aria-valuemin={min}
      aria-valuemax={LIMITS[pane].max}
      title="Drag to resize. Double-click to reset."
      tabIndex={0}
      onPointerDown={onPointerDown}
      onKeyDown={onKeyDown}
      onDoubleClick={reset}
    />
  );
}
