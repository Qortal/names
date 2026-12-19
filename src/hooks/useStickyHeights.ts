import { useLayoutEffect, useState } from 'react';

/** Where the head sticks: the height of the sticky card above it. */
export const STICKY_CARD_HEIGHT = '--sticky-card-height';

/**
 * Keeps a scrolling page in step with a sticky card at its top and a sticky
 * head under it, as they fold and grow: the card's height goes in
 * `--sticky-card-height`, for the head's `top`, and both heights in the
 * page's `scroll-padding-top`, so whatever gets the focus scrolls into view
 * below them rather than under them. Pass `cardRef` and `headRef` to the two.
 */
export function useStickyHeights(scroller: HTMLElement | null) {
  const [card, setCard] = useState<HTMLElement | null>(null);
  const [head, setHead] = useState<HTMLElement | null>(null);

  useLayoutEffect(() => {
    if (!scroller) return;
    const height = (el: HTMLElement | null) =>
      el ? el.getBoundingClientRect().height : 0;
    const apply = () => {
      const cardHeight = height(card);
      scroller.style.setProperty(STICKY_CARD_HEIGHT, `${cardHeight}px`);
      scroller.style.scrollPaddingTop = `${cardHeight + height(head)}px`;
    };
    // Called before the frame is drawn, so the head follows the card as it
    // folds without lagging a frame behind.
    const observer = new ResizeObserver(apply);
    if (card) observer.observe(card);
    if (head) observer.observe(head);
    apply();
    return () => {
      observer.disconnect();
      scroller.style.removeProperty(STICKY_CARD_HEIGHT);
      scroller.style.scrollPaddingTop = '';
    };
  }, [scroller, card, head]);

  return { cardRef: setCard, headRef: setHead };
}
