import { useEffect, useRef, useState, type RefObject } from 'react';

export interface RowWindow {
  /** First row to draw, and one past the last. */
  start: number;
  end: number;
  /** The last row that is actually on screen (not counting the extra rows drawn above and below). */
  lastVisible: number;
}

/**
 * Which rows to draw for a scrolled list of equal-height rows. Rows outside the screen are not drawn at all, which is
 * what keeps 20,000 records smooth. `overscan` extra rows above and below stop blank flashes while scrolling.
 */
export function visibleWindow(
  scrollTop: number,
  viewport: number,
  rowHeight: number,
  count: number,
  overscan = 8,
): RowWindow {
  if (count === 0) return { start: 0, end: 0, lastVisible: -1 };
  const first = Math.max(0, Math.floor(scrollTop / rowHeight));
  const last = Math.min(count - 1, Math.max(first, Math.ceil((scrollTop + viewport) / rowHeight) - 1));
  return {
    start: Math.max(0, first - overscan),
    end: Math.min(count, last + 1 + overscan),
    lastVisible: last,
  };
}

const fallbackViewport = 600; // used before the first measurement, and in tests where nothing has a size

/** Follows the scroll position and size of `scroller` and gives the rows to draw. */
export function useVirtualRows(scroller: RefObject<HTMLElement | null>, count: number, rowHeight: number) {
  const [scrollTop, setScrollTop] = useState(0);
  const [viewport, setViewport] = useState(fallbackViewport);
  const frame = useRef(0);

  // The size is read when the list is first drawn and again whenever the window is resized.
  useEffect(() => {
    const el = scroller.current;
    if (!el || typeof ResizeObserver === 'undefined') return undefined;
    const observer = new ResizeObserver(() => setViewport(el.clientHeight || fallbackViewport));
    observer.observe(el);
    return () => observer.disconnect();
  }, [scroller]);

  useEffect(() => () => cancelAnimationFrame(frame.current), []);

  const onScroll = () => {
    // One update per frame, however fast the wheel spins.
    cancelAnimationFrame(frame.current);
    frame.current = requestAnimationFrame(() => setScrollTop(scroller.current?.scrollTop ?? 0));
  };

  // When the list gets shorter the browser moves the scroll position back by itself; this keeps the numbers in step.
  const top = Math.min(scrollTop, Math.max(0, count * rowHeight - viewport));
  const rows = visibleWindow(top, viewport, rowHeight, count);
  return { ...rows, onScroll };
}
