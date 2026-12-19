import { act, renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { useCompactOnScroll } from './useCompactOnScroll';

/** A scroller with the given room to scroll, its position set by hand. */
function makeScroller(room: number) {
  const el = document.createElement('div');
  let top = 0;
  Object.defineProperty(el, 'clientHeight', { value: 400 });
  Object.defineProperty(el, 'scrollHeight', { value: 400 + room });
  Object.defineProperty(el, 'scrollTop', {
    get: () => top,
    set: (value: number) => {
      top = value;
    },
  });
  const scrollTo = (value: number) => {
    top = value;
    el.dispatchEvent(new Event('scroll'));
  };
  return { el, scrollTo };
}

function setup(room = 1000) {
  const hook = renderHook(() => useCompactOnScroll());
  const scroller = makeScroller(room);
  act(() => hook.result.current.scrollerRef(scroller.el));
  return { hook, ...scroller };
}

describe('useCompactOnScroll', () => {
  it('folds once the list is scrolled down and unfolds back at the top', () => {
    const { hook, scrollTo } = setup();
    expect(hook.result.current.compact).toBe(false);
    act(() => scrollTo(10));
    expect(hook.result.current.compact).toBe(false);
    act(() => scrollTo(120));
    expect(hook.result.current.compact).toBe(true);
    // Folded, it stays so until the very top.
    act(() => scrollTo(5));
    expect(hook.result.current.compact).toBe(true);
    act(() => scrollTo(0));
    expect(hook.result.current.compact).toBe(false);
  });

  it('stays open over a list with little to scroll', () => {
    const { hook, scrollTo } = setup(200);
    act(() => scrollTo(150));
    expect(hook.result.current.compact).toBe(false);
  });

  it('holds still while the search is being typed in', () => {
    const { hook, scrollTo } = setup();
    act(() => scrollTo(300));
    act(() => hook.result.current.hold(true));
    // The results got shorter and the list went back to the top.
    act(() => scrollTo(0));
    expect(hook.result.current.compact).toBe(true);
    act(() => hook.result.current.hold(false));
    expect(hook.result.current.compact).toBe(false);
  });

  it('unfolds on a scroll up when the list is already at the top', () => {
    const { hook, el, scrollTo } = setup();
    act(() => scrollTo(300));
    expect(hook.result.current.compact).toBe(true);
    act(() => {
      // Back at the top with no scroll event, as when the list got shorter.
      el.scrollTop = 0;
      el.dispatchEvent(new WheelEvent('wheel', { deltaY: -40 }));
    });
    expect(hook.result.current.compact).toBe(false);
  });

  it('opens again when the list goes away', () => {
    const { hook, scrollTo } = setup();
    act(() => scrollTo(300));
    expect(hook.result.current.compact).toBe(true);
    act(() => hook.result.current.scrollerRef(null));
    expect(hook.result.current.compact).toBe(false);
  });
});
