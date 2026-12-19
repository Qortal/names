import { act, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { STICKY_CARD_HEIGHT, useStickyHeights } from './useStickyHeights';

/** An element whose height can be changed, as a fold would. */
function sized(height: number) {
  const el = document.createElement('div');
  let current = height;
  vi.spyOn(el, 'getBoundingClientRect').mockImplementation(
    () => ({ height: current }) as DOMRect
  );
  return { el, resize: (value: number) => (current = value) };
}

describe('useStickyHeights', () => {
  const observers: Array<() => void> = [];
  afterEach(() => {
    observers.length = 0;
    vi.unstubAllGlobals();
  });

  it('keeps the card height and the room both take on the page', () => {
    vi.stubGlobal(
      'ResizeObserver',
      class {
        constructor(callback: () => void) {
          observers.push(callback);
        }
        observe() {}
        disconnect() {}
      }
    );
    const page = document.createElement('main');
    const card = sized(240);
    const head = sized(120);
    const hook = renderHook(() => useStickyHeights(page));
    act(() => {
      hook.result.current.cardRef(card.el);
      hook.result.current.headRef(head.el);
    });
    expect(page.style.getPropertyValue(STICKY_CARD_HEIGHT)).toBe('240px');
    expect(page.style.scrollPaddingTop).toBe('360px');

    // The card folds to its slim bar; the head follows it up.
    card.resize(70);
    act(() => observers[observers.length - 1]?.());
    expect(page.style.getPropertyValue(STICKY_CARD_HEIGHT)).toBe('70px');
    expect(page.style.scrollPaddingTop).toBe('190px');

    // Leaving the page takes both back.
    hook.unmount();
    expect(page.style.getPropertyValue(STICKY_CARD_HEIGHT)).toBe('');
    expect(page.style.scrollPaddingTop).toBe('');
  });
});
