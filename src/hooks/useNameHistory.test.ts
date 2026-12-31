import { act, renderHook, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { giftId } from '../api/gifts';
import { HISTORY_PAGE, type NameEvent } from '../api/history';
import { GIVER, makeGift, NOW, TAKER } from '../test/giftFixtures';
import { fetchCallsFor, mockFetchRoute } from '../test/setup';
import type { GiftView } from './useGifts';
import {
  historyEntries,
  useHasNameTrades,
  useNameHistory,
} from './useNameHistory';

const register = (name: string, timestamp: number) => ({
  type: 'REGISTER_NAME',
  signature: `sig-${name}`,
  timestamp,
  creatorAddress: GIVER,
  name,
});

const event = (
  name: string,
  timestamp: number,
  fields: Partial<NameEvent> = {}
): NameEvent => ({
  kind: 'registered',
  signature: `sig-${name}`,
  timestamp,
  name,
  ...fields,
});

const view = (name: string, created: number): GiftView => ({
  gift: makeGift(name, 2.5, { createdAt: created }),
  status: 'given',
  payback: null,
});

describe('the history’s lines', () => {
  const none = { incoming: [], outgoing: [] };

  it('puts transactions and past gifts together, newest first', () => {
    const given = view('spare', NOW + 2);
    const entries = historyEntries({
      filter: 'all',
      events: [event('new', NOW + 3), event('old', NOW + 1)],
      more: false,
      gifts: { incoming: [], outgoing: [given] },
      address: GIVER,
    });
    expect(entries.map((entry) => entry.key)).toEqual([
      'sig-new',
      giftId(given.gift),
      'sig-old',
    ]);
  });

  it("shows a gift's own sale and purchase only as the gift", () => {
    const given = view('spare', NOW);
    const entries = historyEntries({
      filter: 'all',
      events: [
        event('spare', NOW + 10, {
          kind: 'sold',
          signature: 'buy',
          price: 2.5,
          party: TAKER,
        }),
      ],
      more: false,
      gifts: { incoming: [], outgoing: [given] },
      address: GIVER,
    });
    expect(entries.map((entry) => entry.type)).toEqual(['gift']);
  });

  it('keeps older gifts back while Core has older transactions', () => {
    const args = {
      filter: 'all' as const,
      events: [event('recent', NOW + 5)],
      gifts: { incoming: [], outgoing: [view('spare', NOW)] },
      address: GIVER,
    };
    expect(historyEntries({ ...args, more: true })).toHaveLength(1);
    expect(historyEntries({ ...args, more: false })).toHaveLength(2);
  });

  it('shows only gifts, or only transactions, for those filters', () => {
    const args = {
      events: [event('alpha', NOW)],
      more: false,
      gifts: { incoming: [view('spare', NOW)], outgoing: [] },
      address: GIVER,
    };
    expect(
      historyEntries({ ...args, filter: 'gifts', events: [] }).map(
        (entry) => entry.type
      )
    ).toEqual(['gift']);
    expect(
      historyEntries({ ...args, filter: 'names' }).map((entry) => entry.type)
    ).toEqual(['event']);
    expect(
      historyEntries({ ...args, filter: 'sales', gifts: none })
    ).toHaveLength(1);
  });
});

describe('useNameHistory', () => {
  it('reads a page at a time, without a line twice', async () => {
    mockFetchRoute('/transactions/search', (url) => {
      const offset = Number(url.searchParams.get('offset'));
      if (offset === 0)
        return Array.from({ length: HISTORY_PAGE }, (_, i) =>
          register(`n${i}`, NOW - i)
        );
      // A transaction made meanwhile pushed the last one onto this page.
      return [
        register(`n${HISTORY_PAGE - 1}`, NOW - HISTORY_PAGE + 1),
        register('first', NOW - 1000),
      ];
    });
    const { result } = renderHook(() => useNameHistory(GIVER, 'all'));
    await waitFor(() => expect(result.current.status).toBe('ready'));
    expect(result.current.events).toHaveLength(HISTORY_PAGE);
    expect(result.current.more).toBe(true);

    act(() => result.current.loadMore());
    await waitFor(() => expect(result.current.more).toBe(false));
    expect(result.current.events).toHaveLength(HISTORY_PAGE + 1);
    const { events } = result.current;
    expect(events[events.length - 1].name).toBe('first');
  });

  it('starts again for another filter, and reads nothing for gifts', async () => {
    mockFetchRoute('/transactions/search', [register('alpha', NOW)]);
    const { result, rerender } = renderHook(
      ({ filter }) => useNameHistory(GIVER, filter),
      { initialProps: { filter: 'all' as 'all' | 'gifts' | 'names' } }
    );
    await waitFor(() => expect(result.current.events).toHaveLength(1));
    rerender({ filter: 'gifts' });
    await waitFor(() => expect(result.current.events).toHaveLength(0));
    expect(result.current.status).toBe('ready');
    rerender({ filter: 'names' });
    await waitFor(() => expect(result.current.events).toHaveLength(1));
    expect(fetchCallsFor('/transactions/search')).toHaveLength(2);
  });

  it('tries a failed page again', async () => {
    let fail = true;
    mockFetchRoute('/transactions/search', () =>
      fail ? new Response('busy', { status: 503 }) : [register('alpha', NOW)]
    );
    const { result } = renderHook(() => useNameHistory(GIVER, 'all'));
    await waitFor(() => expect(result.current.status).toBe('error'));
    fail = false;
    act(() => result.current.loadMore());
    await waitFor(() => expect(result.current.status).toBe('ready'));
    expect(result.current.events.map((e) => e.name)).toEqual(['alpha']);
  });
});

describe('useHasNameTrades', () => {
  it('asks again as names come and go, until there is a trade', async () => {
    let traded = false;
    mockFetchRoute('/transactions/search', () =>
      traded ? [{ type: 'BUY_NAME', signature: 'b' }] : []
    );
    const { result, rerender } = renderHook(
      ({ count }) => useHasNameTrades(GIVER, count),
      { initialProps: { count: 3 } }
    );
    await waitFor(() =>
      expect(fetchCallsFor('/transactions/search')).toHaveLength(1)
    );
    expect(result.current).toBe(false);
    traded = true;
    rerender({ count: 2 });
    await waitFor(() => expect(result.current).toBe(true));
    rerender({ count: 1 });
    // Known now: not asked again.
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(fetchCallsFor('/transactions/search')).toHaveLength(2);
  });

  it('says no without an account', () => {
    const { result } = renderHook(() => useHasNameTrades(null));
    expect(result.current).toBe(false);
  });
});
