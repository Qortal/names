import { act, renderHook } from '@testing-library/react';
import { createStore, Provider } from 'jotai';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NAME_AUCTION_ID, resetAuctionCaches } from '../api/auctions';
import { resetNamesApiCaches } from '../api/names';
import { GIVER } from '../test/giftFixtures';
import { mockFetchRoute } from '../test/setup';
import { useMarket } from './useMarket';
import { useMyAuctions } from './useMyAuctions';

const DAY = 86_400_000;
const NOW = Date.UTC(2026, 11, 28, 18);

const row = (name: string) => ({
  name,
  service: 'DOCUMENT',
  identifier: NAME_AUCTION_ID,
  created: NOW - DAY,
  metadata: {
    title: 'Name auction',
    description: `nameauc:AUCxxxx1;s:${NOW - DAY};e:${NOW + DAY};b:5;x:5;o:${GIVER}`,
  },
});

/** The listings the node has; null while it doesn't answer. */
let rows: ReturnType<typeof row>[] | null;

const wrapper = ({ children }: { children: ReactNode }) => (
  <Provider store={createStore()}>{children}</Provider>
);
const wait = (minutes: number) =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(minutes * 60_000);
  });

beforeEach(() => {
  vi.useFakeTimers({ now: NOW });
  vi.spyOn(console, 'error').mockImplementation(() => {});
  resetAuctionCaches();
  resetNamesApiCaches();
  mockFetchRoute('/transactions/search', []);
  mockFetchRoute('/names/', (url) => ({
    name: decodeURIComponent(url.pathname.slice('/names/'.length)),
    owner: GIVER,
  }));
  mockFetchRoute(
    '/arbitrary/resources/search',
    () => rows ?? new Response('busy', { status: 500 })
  );
});
afterEach(() => vi.useRealTimers());

describe('the auctions', () => {
  it.each([
    [
      'the account runs',
      () => renderHook(() => [...useMyAuctions(GIVER).keys()], { wrapper }),
    ],
    [
      'on the market',
      () =>
        renderHook(() => useMarket().items.map((item) => item.name), {
          wrapper,
        }),
    ],
  ])(
    '%s are read again after a failure, and as they change',
    async (_which, open) => {
      rows = null;
      const { result } = open();
      await wait(0);
      expect(result.current).toEqual([]);
      rows = [row('spare')];
      await wait(10);
      expect(result.current).toEqual(['spare']);
      // A node that is away for a while takes none of them off the page.
      rows = null;
      await wait(10);
      expect(result.current).toEqual(['spare']);
      rows = [row('spare'), row('extra')];
      await wait(20);
      expect(result.current).toEqual(['spare', 'extra']);
    }
  );
});
