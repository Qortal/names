import { beforeEach, describe, expect, it } from 'vitest';
import { mockFetchRoute } from '../test/setup';
import type { AuctionTerms, Bid } from '../utils/auctionRules';
import {
  bidConfirmedAt,
  CONFIRM_GRACE_MS,
  lateWinningBids,
  resetConfirmCaches,
} from './auctionConfirm';

const T0 = 1_800_000_000_000;
const MIN = 60_000;
const terms: AuctionTerms = {
  v: 1,
  start: T0,
  end: T0 + 60 * MIN,
  startingBid: 10,
  extendMinutes: 0,
};
const bid = (bidder: string, id: string, amount: number, at: number): Bid => ({
  id,
  bidder,
  amount,
  created: T0 + at * MIN,
});

type Tx = {
  identifier: string;
  name: string;
  timestamp: number;
  blockHeight: number;
};

/** A node: names' addresses, their ARBITRARY transactions (newest first), and blocks' times. */
function node(txs: Record<string, Tx[]>, blocks: Record<number, number>) {
  mockFetchRoute('/names/', (url) => {
    const name = decodeURIComponent(url.pathname.slice('/names/'.length));
    return { name, owner: `Q${name}` };
  });
  mockFetchRoute('/transactions/search', (url) => {
    const offset = Number(url.searchParams.get('offset'));
    return (txs[url.searchParams.get('address') ?? ''] ?? []).slice(
      offset,
      offset + 50
    );
  });
  mockFetchRoute('/blocks/byheight/', (url) => {
    const height = Number(url.pathname.split('/').pop());
    return { height, timestamp: blocks[height] };
  });
}

beforeEach(() => resetConfirmCaches());

describe('checking a winner against the chain', () => {
  it("finds when Core confirmed a bid: its first transaction's block", async () => {
    const ann = bid('Ann', 'q-store-namebid-AUCxxxx1-AAA111', 12, 10);
    node(
      {
        QAnn: [
          {
            identifier: 'other',
            name: 'Ann',
            timestamp: T0 + 20 * MIN,
            blockHeight: 9,
          },
          {
            identifier: ann.id,
            name: 'Ann',
            timestamp: ann.created,
            blockHeight: 7,
          },
        ],
      },
      { 7: ann.created + MIN }
    );
    expect(await bidConfirmedAt(ann, T0 - 86_400_000)).toBe(ann.created + MIN);
    // Not found (not confirmed yet, say): it can't be told.
    expect(
      await bidConfirmedAt(
        bid('Bo', 'q-store-namebid-AUCxxxx1-BBB222', 13, 11),
        T0
      )
    ).toBeNull();
  });

  it('leaves out a winning bid confirmed much later than it claims, and the next one then wins', async () => {
    const honest = bid('Ann', 'q-store-namebid-AUCxxxx1-AAA111', 12, 10);
    // Dated inside the auction, confirmed two hours after it ended.
    const late = bid('Mal', 'q-store-namebid-AUCxxxx1-MMM999', 20, 50);
    node(
      {
        QAnn: [
          {
            identifier: honest.id,
            name: 'Ann',
            timestamp: honest.created,
            blockHeight: 7,
          },
        ],
        QMal: [
          {
            identifier: late.id,
            name: 'Mal',
            timestamp: late.created,
            blockHeight: 99,
          },
        ],
      },
      { 7: honest.created + MIN, 99: terms.end + 120 * MIN }
    );
    expect(
      await lateWinningBids(
        terms,
        [honest, late],
        'spare',
        terms.end + 200 * MIN
      )
    ).toEqual([late.id]);
    // A bid confirmed within the grace counts.
    resetConfirmCaches();
    node(
      {
        QMal: [
          {
            identifier: late.id,
            name: 'Mal',
            timestamp: late.created,
            blockHeight: 98,
          },
        ],
      },
      { 98: late.created + CONFIRM_GRACE_MS }
    );
    expect(
      await lateWinningBids(
        terms,
        [honest, late],
        'spare',
        terms.end + 200 * MIN
      )
    ).toEqual([]);
  });
});
