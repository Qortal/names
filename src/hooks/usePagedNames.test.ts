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

  it.each(['_', '%'])(
    'finds only the names with a %s when one is typed',
    async (sign) => {
      // Core reads the two as "any character" and "anything".
      const names = Array.from({ length: 7_000 }, (_, i) => ({
        name: i % 100 === 0 ? `A${sign}b${i}` : `axb${i}`,
        owner: 'QOwner',
      }));
      mockFetchRoute('/names/search', (url) => {
        const from = Number(url.searchParams.get('offset'));
        const limit = Number(url.searchParams.get('limit'));
        return names.slice(from, from + limit);
      });
      const { result } = renderHook(() => usePagedNames(`a${sign}B`));
      await waitFor(() => expect(result.current.status).toBe('ready'));
      expect(result.current.names.length).toBeGreaterThanOrEqual(NAMES_PAGE);
      expect(result.current.done).toBe(false);
      act(() => result.current.loadMore());
      await waitFor(() => expect(result.current.done).toBe(true));
      expect(result.current.names.map((n) => n.name)).toEqual(
        names.filter((n) => n.name.includes(sign)).map((n) => n.name)
      );
      expect(fetchCallsFor('/names/search').length).toBeLessThan(12);
    }
  );

  it('reads no further for a query that is gone, or once the page is left', async () => {
    // Nothing has a "%" here, so all of them are read for it.
    const answers: Array<() => void> = [];
    mockFetchRoute('/names/search', (url) =>
      url.searchParams.get('query') === 'bob'
        ? page(0, 1)
        : new Promise((resolve) =>
            answers.push(() =>
              resolve(page(0, Number(url.searchParams.get('limit'))))
            )
          )
    );
    const { result, rerender, unmount } = renderHook(
      ({ query }) => usePagedNames(query),
      { initialProps: { query: '%' } }
    );
    const reads = () => fetchCallsFor('/names/search?query=%25').length;
    const answer = () => act(async () => answers.pop()?.());
    await waitFor(() => expect(reads()).toBe(1));
    await answer();
    await waitFor(() => expect(reads()).toBe(2));
    rerender({ query: 'bob' });
    await waitFor(() => expect(result.current.status).toBe('ready'));
    await answer();
    expect(reads()).toBe(2);
    rerender({ query: '%' });
    await waitFor(() => expect(reads()).toBe(3));
    unmount();
    await answer();
    expect(reads()).toBe(3);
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
