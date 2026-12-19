import { useCallback, useRef, useState } from 'react';

/** How far the list (or the page) scrolls down before the card above folds. */
const FOLD_AFTER = 24;
/**
 * The scroll room the list needs before the card folds: more than any
 * layout's card and primary name give up by folding, so the list never ends
 * up too short to scroll back up and unfold it.
 */
const SPARE_ROOM = 400;
/** How far a finger pulls down, at the top, to open the card again. */
const PULL = 48;

/** The nearest ancestor that scrolls, such as the page's main area. */
function scrollParent(el: HTMLElement): HTMLElement | null {
  for (let node = el.parentElement; node; node = node.parentElement) {
    const { overflowY } = getComputedStyle(node);
    if (overflowY === 'auto' || overflowY === 'scroll') return node;
  }
  return null;
}

/**
 * Whether a card above a scrolling list is folded: from when the list is
 * scrolled down until it is back at the top. On a short screen, where the
 * page itself scrolls, scrolling the page down folds it too; only the list
 * opens it again (back at its top, a scroll up there or a pull down), so the
 * card folding and the page no longer needing to scroll can't undo each
 * other. Pass `scrollerRef` to the list's scroller. While `hold(true)` is in
 * force (a search being typed in) the state stays as it is, so the list
 * shrinking under the typing never moves the field.
 */
export function useCompactOnScroll() {
  const [compact, setCompact] = useState(false);
  const scroller = useRef<HTMLElement | null>(null);
  const page = useRef<HTMLElement | null>(null);
  const held = useRef(false);
  const touchStart = useRef<number | null>(null);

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

  const onPageScroll = useCallback(() => {
    const el = page.current;
    if (!held.current && el && el.scrollTop > FOLD_AFTER) setCompact(true);
  }, []);

  // At the top already, a scroll up or a pull down sends no scroll event.
  const atTop = () =>
    (page.current?.scrollTop ?? 0) <= 0 &&
    (scroller.current?.scrollTop ?? 0) <= 0;
  const onWheel = useCallback((event: WheelEvent) => {
    if (!held.current && event.deltaY < 0 && atTop()) setCompact(false);
  }, []);
  const onTouchStart = useCallback((event: TouchEvent) => {
    touchStart.current = event.touches[0]?.clientY ?? null;
  }, []);
  const onTouchMove = useCallback((event: TouchEvent) => {
    const start = touchStart.current;
    const y = event.touches[0]?.clientY;
    if (held.current || start === null || y === undefined) return;
    if (y - start > PULL && atTop()) {
      touchStart.current = null;
      setCompact(false);
    }
  }, []);

  const scrollerRef = useCallback(
    (node: HTMLElement | Window | null) => {
      const oldList = scroller.current;
      const oldSurface = page.current ?? oldList;
      oldList?.removeEventListener('scroll', update);
      page.current?.removeEventListener('scroll', onPageScroll);
      oldSurface?.removeEventListener('wheel', onWheel);
      oldSurface?.removeEventListener('touchstart', onTouchStart);
      oldSurface?.removeEventListener('touchmove', onTouchMove);

      const el = node instanceof HTMLElement ? node : null;
      scroller.current = el;
      page.current = el ? scrollParent(el) : null;
      if (el) {
        // Wheel and touches anywhere on the page, the card included.
        const surface = page.current ?? el;
        const passive = { passive: true };
        el.addEventListener('scroll', update, passive);
        page.current?.addEventListener('scroll', onPageScroll, passive);
        surface.addEventListener('wheel', onWheel, passive);
        surface.addEventListener('touchstart', onTouchStart, passive);
        surface.addEventListener('touchmove', onTouchMove, passive);
      }
      update();
    },
    [update, onPageScroll, onWheel, onTouchStart, onTouchMove]
  );

  // Let go, the card stays as it is until the list or a gesture moves it.
  const hold = useCallback((on: boolean) => {
    held.current = on;
  }, []);

  return { compact, scrollerRef, hold };
}
