import { act, renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { useCompactOnScroll } from './useCompactOnScroll';

/** An element that scrolls by hand, with the given room to scroll. */
function scrollable(el: HTMLElement, room: number) {
  let top = 0;
  Object.defineProperty(el, 'clientHeight', { value: 400 });
  Object.defineProperty(el, 'scrollHeight', { value: 400 + room });
  Object.defineProperty(el, 'scrollTop', {
    get: () => top,
    set: (value: number) => {
      top = value;
    },
  });
  return (value: number) => {
    top = value;
    el.dispatchEvent(new Event('scroll'));
  };
}

/** The list, inside a page that scrolls as the app's main area does. */
function setup(room = 1000) {
  const hook = renderHook(() => useCompactOnScroll());
  const page = document.createElement('main');
  page.style.overflowY = 'auto';
  const list = document.createElement('div');
  page.append(list);
  document.body.append(page);
  const scrollTo = scrollable(list, room);
  const scrollPageTo = scrollable(page, 100);
  act(() => hook.result.current.scrollerRef(list));
  const touch = (type: string, y: number) =>
    page.dispatchEvent(
      Object.assign(new Event(type), { touches: [{ clientY: y }] })
    );
  return { hook, list, page, scrollTo, scrollPageTo, touch };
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

  it('folds when the page itself scrolls down, as on a short screen', () => {
    const { hook, scrollPageTo } = setup(200);
    act(() => scrollPageTo(40));
    expect(hook.result.current.compact).toBe(true);
    // The page no longer needs to scroll: that alone doesn't open it.
    act(() => scrollPageTo(0));
    expect(hook.result.current.compact).toBe(true);
  });

  it('opens on a scroll up or a pull down at the top', () => {
    const { hook, list, scrollPageTo, touch } = setup();
    act(() => scrollPageTo(40));
    act(() => scrollPageTo(0));
    act(() => {
      list.dispatchEvent(
        new WheelEvent('wheel', { deltaY: -40, bubbles: true })
      );
    });
    expect(hook.result.current.compact).toBe(false);

    act(() => scrollPageTo(40));
    act(() => scrollPageTo(0));
    act(() => touch('touchstart', 100));
    act(() => touch('touchmove', 120));
    expect(hook.result.current.compact).toBe(true);
    act(() => touch('touchmove', 160));
    expect(hook.result.current.compact).toBe(false);
  });

  it('holds still while the search is being typed in', () => {
    const { hook, scrollTo, scrollPageTo } = setup();
    act(() => scrollTo(300));
    act(() => hook.result.current.hold(true));
    // The results got shorter and the list went back to the top.
    act(() => scrollTo(0));
    expect(hook.result.current.compact).toBe(true);
    act(() => hook.result.current.hold(false));
    expect(hook.result.current.compact).toBe(true);
    act(() => scrollTo(0));
    expect(hook.result.current.compact).toBe(false);
    // Nor does the page fold it while the search is held.
    act(() => hook.result.current.hold(true));
    act(() => scrollPageTo(40));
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
