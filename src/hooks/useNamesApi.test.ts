import { act, renderHook, waitFor } from '@testing-library/react';
import { createStore, Provider } from 'jotai';
import { createElement, type ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  AVATAR_BATCH,
  rememberAvatar,
  resetNamesApiCaches,
} from '../api/names';
import { forceRefreshAtom } from '../state/global/names';
import { fetchCallsFor, mockFetchRoute } from '../test/setup';
import { useAvatarStatuses, useUnitFee } from './useNamesApi';

describe('useAvatarStatuses', () => {
  beforeEach(() => resetNamesApiCaches());

  it('shows known answers at once and the rest after one search', async () => {
    rememberAvatar('alice', true);
    mockFetchRoute('/arbitrary/resources/searchsimple', [{ name: 'carol' }]);
    const store = createStore();
    const wrapper = ({ children }: { children: ReactNode }) =>
      createElement(Provider, { store }, children);
    const { result } = renderHook(
      () => useAvatarStatuses(['alice', 'bob', 'carol']),
      { wrapper }
    );
    expect(result.current).toEqual({ alice: true });
    await waitFor(() =>
      expect(result.current).toEqual({ alice: true, bob: false, carol: true })
    );
    expect(fetchCallsFor('/arbitrary/resources/searchsimple')).toHaveLength(1);
  });

  it('picks up a published avatar when the refresh atom changes', async () => {
    mockFetchRoute('/arbitrary/resources/searchsimple', []);
    const store = createStore();
    const wrapper = ({ children }: { children: ReactNode }) =>
      createElement(Provider, { store }, children);
    const { result } = renderHook(() => useAvatarStatuses(['bob']), {
      wrapper,
    });
    await waitFor(() => expect(result.current).toEqual({ bob: false }));
    // What the avatar dialog does after a publish.
    rememberAvatar('bob', true);
    act(() => store.set(forceRefreshAtom));
    await waitFor(() => expect(result.current).toEqual({ bob: true }));
    expect(fetchCallsFor('/arbitrary/resources/searchsimple')).toHaveLength(1);
  });

  it('keeps a name pending (undefined) when the search fails', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    mockFetchRoute(
      '/arbitrary/resources/searchsimple',
      () => new Response('', { status: 503 })
    );
    const store = createStore();
    const wrapper = ({ children }: { children: ReactNode }) =>
      createElement(Provider, { store }, children);
    const { result } = renderHook(() => useAvatarStatuses(['bob']), {
      wrapper,
    });
    await waitFor(() =>
      expect(fetchCallsFor('/arbitrary/resources/searchsimple')).toHaveLength(1)
    );
    expect(result.current.bob).toBeUndefined();
  });
});

describe('an answer that did not come', () => {
  beforeEach(() => {
    resetNamesApiCaches();
    vi.useFakeTimers();
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });
  afterEach(() => vi.useRealTimers());
  const wait = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

  it('is asked for again, and the other avatars show meanwhile', async () => {
    const names = Array.from({ length: AVATAR_BATCH + 2 }, (_, i) => `n${i}`);
    let down = true;
    mockFetchRoute('/arbitrary/resources/searchsimple', (url) =>
      down && url.searchParams.getAll('name').includes('n51')
        ? new Response('', { status: 503 })
        : [{ name: 'n1' }, { name: 'n51' }]
    );
    const { result } = renderHook(() => useAvatarStatuses(names));
    await wait(1_000);
    expect(result.current).toMatchObject({ n0: false, n1: true, n49: false });
    expect(result.current.n51).toBeUndefined();

    down = false;
    await wait(60_000);
    expect(result.current).toMatchObject({ n1: true, n50: false, n51: true });
    // Only the names that had no answer were asked for again.
    const asked = fetchCallsFor('/arbitrary/resources/searchsimple').map(
      (call) => call.split('&name=').length - 1
    );
    expect(asked).toEqual([50, 2, 2]);
  });

  it('is asked for less and less often, and not once the page is gone', async () => {
    mockFetchRoute(
      '/arbitrary/resources/searchsimple',
      () => new Response('', { status: 503 })
    );
    const { unmount } = renderHook(() => useAvatarStatuses(['bob']));
    const calls = () =>
      fetchCallsFor('/arbitrary/resources/searchsimple').length;
    await wait(10 * 60_000);
    expect(calls()).toBeGreaterThan(3);
    expect(calls()).toBeLessThan(12);
    const before = calls();
    unmount();
    await wait(10 * 60_000);
    expect(calls()).toBe(before);
  });

  it('is asked for again when it was a fee', async () => {
    let down = true;
    mockFetchRoute('/transactions/unitfee', () =>
      down ? new Response('', { status: 503 }) : '1000000'
    );
    const { result } = renderHook(() => useUnitFee('BUY_NAME'));
    await wait(1_000);
    expect(result.current).toBeNull();
    down = false;
    await wait(60_000);
    expect(result.current).toBe(0.01);
    expect(fetchCallsFor('/transactions/unitfee')).toHaveLength(2);
  });
});
