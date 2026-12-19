import { useCallback, useRef, useState } from 'react';

/** How far the list scrolls down before the card above it folds. */
const FOLD_AFTER = 24;
/**
 * The scroll room the list needs before the card folds: more than any
 * layout's card gives up by folding, so the list never ends up too short to
 * scroll back up and unfold it.
 */
const SPARE_ROOM = 280;

/**
 * Whether a card above a scrolling list is folded: from when the list is
 * scrolled down until it is back at the top. Pass `scrollerRef` to the list's
 * scroller. While `hold(true)` is in force (a search being typed in) the
 * state stays as it is, so the list shrinking under the typing never moves
 * the field.
 */
export function useCompactOnScroll() {
  const [compact, setCompact] = useState(false);
  const scroller = useRef<HTMLElement | null>(null);
  const held = useRef(false);

  const update = useCallback(() => {
    if (held.current) return;
    const el = scroller.current;
    if (!el) {
      setCompact(false);
      return;
    }
    const top = el.scrollTop;
    const room = el.scrollHeight - el.clientHeight;
    setCompact((was) =>
      was ? top > 0 : top > FOLD_AFTER && room > SPARE_ROOM
    );
  }, []);

  // At the top already, a scroll up sends no scroll event: unfold on the wheel.
  const onWheel = useCallback((event: WheelEvent) => {
    const el = scroller.current;
    if (!held.current && el && event.deltaY < 0 && el.scrollTop <= 0)
      setCompact(false);
  }, []);

  const scrollerRef = useCallback(
    (node: HTMLElement | Window | null) => {
      const previous = scroller.current;
      if (previous) {
        previous.removeEventListener('scroll', update);
        previous.removeEventListener('wheel', onWheel);
      }
      const el = node instanceof HTMLElement ? node : null;
      scroller.current = el;
      if (el) {
        el.addEventListener('scroll', update, { passive: true });
        el.addEventListener('wheel', onWheel, { passive: true });
      }
      update();
    },
    [update, onWheel]
  );

  const hold = useCallback(
    (on: boolean) => {
      held.current = on;
      if (!on) update();
    },
    [update]
  );

  return { compact, scrollerRef, hold };
}
