import { act, renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { useCompactOnScroll } from './useCompactOnScroll';

/** A page that scrolls by hand, with the given room to scroll. */
function setup(room = 1000) {
  const page = document.createElement('main');
  let top = 0;
  Object.defineProperty(page, 'clientHeight', { value: 400 });
  Object.defineProperty(page, 'scrollHeight', { value: 400 + room });
  Object.defineProperty(page, 'scrollTop', {
    get: () => top,
    set: (value: number) => {
      top = value;
    },
  });
  document.body.append(page);
  const hook = renderHook(
    ({ scroller }: { scroller: HTMLElement | null }) =>
      useCompactOnScroll(scroller),
    { initialProps: { scroller: page as HTMLElement | null } }
  );
  const scrollTo = (value: number) =>
    act(() => {
      top = value;
      page.dispatchEvent(new Event('scroll'));
    });
  const wheel = (deltaY: number) =>
    act(() => {
      page.dispatchEvent(new WheelEvent('wheel', { deltaY }));
    });
  const touch = (type: string, y: number) =>
    act(() => {
      page.dispatchEvent(
        Object.assign(new Event(type), { touches: [{ clientY: y }] })
      );
    });
  const compact = () => hook.result.current.compact;
  return { hook, page, scrollTo, wheel, touch, compact };
}

describe('useCompactOnScroll', () => {
  it('folds once the page is scrolled down and opens back at the top', () => {
    const { scrollTo, compact } = setup();
    expect(compact()).toBe(false);
    scrollTo(10);
    expect(compact()).toBe(false);
    scrollTo(120);
    expect(compact()).toBe(true);
    // Folded, it stays so until the very top.
    scrollTo(5);
    expect(compact()).toBe(true);
    scrollTo(0);
    expect(compact()).toBe(false);
  });

  it('stays open on a page with little to scroll', () => {
    const { scrollTo, compact } = setup(300);
    scrollTo(150);
    expect(compact()).toBe(false);
  });

  it('holds still while the search is being typed in', () => {
    const { hook, scrollTo, compact } = setup();
    scrollTo(300);
    act(() => hook.result.current.hold(true));
    // The results got shorter and the page went back to the top.
    scrollTo(0);
    expect(compact()).toBe(true);
    act(() => hook.result.current.hold(false));
    expect(compact()).toBe(true);
    // Nor does the page fold it while the search is held.
    scrollTo(300);
    scrollTo(0);
    expect(compact()).toBe(false);
    act(() => hook.result.current.hold(true));
    scrollTo(300);
    expect(compact()).toBe(false);
  });

  it('opens on a scroll up or a pull down at the top', () => {
    const { hook, scrollTo, wheel, touch, compact } = setup();
    const foldAtTop = () => {
      scrollTo(300);
      act(() => hook.result.current.hold(true));
      scrollTo(0);
      act(() => hook.result.current.hold(false));
      expect(compact()).toBe(true);
    };

    foldAtTop();
    wheel(40);
    expect(compact()).toBe(true);
    wheel(-40);
    expect(compact()).toBe(false);

    foldAtTop();
    touch('touchstart', 100);
    touch('touchmove', 120);
    expect(compact()).toBe(true);
    touch('touchmove', 160);
    expect(compact()).toBe(false);
  });

  it('takes no scroll up or pull down for one while scrolled down', () => {
    const { scrollTo, wheel, touch, compact } = setup();
    scrollTo(300);
    wheel(-40);
    touch('touchstart', 100);
    touch('touchmove', 200);
    expect(compact()).toBe(true);
  });

  it('opens again when the page has nothing that scrolls', () => {
    const { hook, scrollTo, compact } = setup();
    scrollTo(300);
    expect(compact()).toBe(true);
    hook.rerender({ scroller: null });
    expect(compact()).toBe(false);
  });
});
