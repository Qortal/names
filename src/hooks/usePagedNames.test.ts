import { act, renderHook, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { NAMES_PAGE } from '../api/names';
import { fetchCallsFor, mockFetchRoute } from '../test/setup';
import { usePagedNames } from './usePagedNames';

const page = (from: number, count: number) =>
  Array.from({ length: count }, (_, i) => ({
    name: `n${from + i}`,
    owner: 'QOwner',
  }));

describe('usePagedNames', () => {
  it('loads every name a page at a time and stops at a short page', async () => {
    mockFetchRoute('/names', (url) => {
      const offset = Number(url.searchParams.get('offset'));
      return offset === 0 ? page(0, NAMES_PAGE) : page(offset, 3);
    });
    const { result } = renderHook(() => usePagedNames(''));
    await waitFor(() => expect(result.current.names).toHaveLength(NAMES_PAGE));
    expect(result.current.done).toBe(false);
    act(() => result.current.loadMore());
    await waitFor(() =>
      expect(result.current.names).toHaveLength(NAMES_PAGE + 3)
    );
    expect(result.current.done).toBe(true);
    expect(fetchCallsFor('/names')).toEqual([
      `/names?limit=${NAMES_PAGE}&offset=0&reverse=false`,
      `/names?limit=${NAMES_PAGE}&offset=${NAMES_PAGE}&reverse=false`,
    ]);
  });

  it('searches when there is a query, and starts over when it changes', async () => {
    mockFetchRoute('/names/search', (url) => [
      { name: `${url.searchParams.get('query')}-1`, owner: 'QOwner' },
    ]);
    const { result, rerender } = renderHook(
      ({ query }) => usePagedNames(query),
      { initialProps: { query: 'ali ce' } }
    );
    await waitFor(() =>
      expect(result.current.names.map((n) => n.name)).toEqual(['ali ce-1'])
    );
    rerender({ query: 'bob' });
    await waitFor(() =>
      expect(result.current.names.map((n) => n.name)).toEqual(['bob-1'])
    );
    expect(fetchCallsFor('/names/search')[0]).toBe(
      `/names/search?query=ali%20ce&prefix=false&limit=${NAMES_PAGE}&offset=0`
    );
  });

  it('keeps each name once when pages overlap', async () => {
    mockFetchRoute('/names', (url) =>
      Number(url.searchParams.get('offset')) === 0
        ? page(0, NAMES_PAGE)
        : page(NAMES_PAGE - 2, 4)
    );
    const { result } = renderHook(() => usePagedNames(''));
    await waitFor(() => expect(result.current.names).toHaveLength(NAMES_PAGE));
    act(() => result.current.loadMore());
    await waitFor(() =>
      expect(result.current.names).toHaveLength(NAMES_PAGE + 2)
    );
  });

  it('reports an error and retries from where it stopped', async () => {
    mockFetchRoute('/names', () => new Response('', { status: 500 }));
    const { result } = renderHook(() => usePagedNames(''));
    await waitFor(() => expect(result.current.status).toBe('error'));
    mockFetchRoute('/names', page(0, 2));
    act(() => result.current.retry());
    await waitFor(() => expect(result.current.names).toHaveLength(2));
    expect(result.current.status).toBe('ready');
  });
});
