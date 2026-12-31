import { useCallback, useEffect, useRef, useState } from 'react';

/** How far the page scrolls down before the card at its top folds. */
const FOLD_AFTER = 24;
/**
 * The scroll room the page needs before the card folds: more than any
 * layout's card and primary name give up by folding, so the page never ends
 * up too short to scroll back up and open it.
 */
const SPARE_ROOM = 400;
/** How far a finger pulls down, at the top, to open the card again. */
const PULL = 48;

/**
 * Whether the card at the top of a scrolling page is folded: from when the
 * page is scrolled down until it is back at the top. While `hold(true)` is in
 * force (a search being typed in) the state stays as it is, so the names
 * shrinking under the typing never move the field. Let go, it stays so until
 * the page scrolls, or a scroll up or a pull down at the top opens it.
 */
export function useCompactOnScroll(scroller: HTMLElement | null) {
  const [compact, setCompact] = useState(false);
  const held = useRef(false);

  useEffect(() => {
    if (!scroller) {
      setCompact(false);
      return;
    }
    const update = () => {
      if (held.current) return;
      const top = scroller.scrollTop;
      const room = scroller.scrollHeight - scroller.clientHeight;
      setCompact((was) =>
        was ? top > 0 : top > FOLD_AFTER && room > SPARE_ROOM
      );
    };
    // At the top already, a scroll up or a pull down sends no scroll event.
    const open = () => {
      if (!held.current && scroller.scrollTop <= 0) setCompact(false);
    };
    const onWheel = (event: WheelEvent) => {
      if (event.deltaY < 0) open();
    };
    let touchStart: number | null = null;
    const onTouchStart = (event: TouchEvent) => {
      touchStart = event.touches[0]?.clientY ?? null;
    };
    const onTouchMove = (event: TouchEvent) => {
      const y = event.touches[0]?.clientY;
      if (touchStart === null || y === undefined || y - touchStart <= PULL)
        return;
      touchStart = null;
      open();
    };

    const passive = { passive: true };
    scroller.addEventListener('scroll', update, passive);
    scroller.addEventListener('wheel', onWheel, passive);
    scroller.addEventListener('touchstart', onTouchStart, passive);
    scroller.addEventListener('touchmove', onTouchMove, passive);
    update();
    return () => {
      scroller.removeEventListener('scroll', update);
      scroller.removeEventListener('wheel', onWheel);
      scroller.removeEventListener('touchstart', onTouchStart);
      scroller.removeEventListener('touchmove', onTouchMove);
    };
  }, [scroller]);

  const hold = useCallback((on: boolean) => {
    held.current = on;
  }, []);

  return { compact, hold };
}
