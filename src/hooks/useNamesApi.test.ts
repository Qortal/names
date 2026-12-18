import { act, renderHook, waitFor } from '@testing-library/react';
import { createStore, Provider } from 'jotai';
import { createElement, type ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { rememberAvatar, resetNamesApiCaches } from '../api/names';
import { forceRefreshAtom } from '../state/global/names';
import { fetchCallsFor, mockFetchRoute } from '../test/setup';
import { useAvatarStatuses } from './useNamesApi';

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
