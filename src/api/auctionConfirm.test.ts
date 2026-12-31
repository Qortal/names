import { beforeEach, describe, expect, it } from 'vitest';
import { mockChain } from '../test/chain';
import { auctionState, type AuctionTerms } from '../utils/auctionRules';
import {
  CONFIRM_GRACE_MS,
  countBids,
  resetConfirmCaches,
  UNREAD_WAIT_MS,
} from './auctionConfirm';
import type { NameBid, UnreadBid } from './auctions';
import { resetPublishCaches } from './publishes';

const T0 = 1_800_000_000_000;
const MIN = 60_000;
const GRACE = CONFIRM_GRACE_MS / MIN;
/** The auction's end, in minutes; the node has blocks up to the two hundredth. */
const END = 60;
const NOW = T0 + 200 * MIN;
const terms: AuctionTerms = {
  v: 1,
  start: T0,
  end: T0 + END * MIN,
  startingBid: 10,
  extendMinutes: 0,
};

let chain: ReturnType<typeof mockChain>;
beforeEach(() => {
  resetConfirmCaches();
  resetPublishCaches();
  chain = mockChain();
});

/** A bid of `amount`, dated `at` minutes in, that a block had at `block` (null: none has it). */
function bid(
  bidder: string,
  amount: number,
  at: number,
  block: number | null = at + 1,
  uid = bidder
): NameBid {
  const signature = `${bidder}-${uid}`;
  chain.txs.set(signature, {
    creatorAddress: `Q${bidder}`,
    ...(block !== null && { blockHeight: T0 + block * MIN }),
  });
  return {
    id: `q-store-namebid-AUCxxxx1-${uid}`,
    bidder,
    amount,
    created: T0 + at * MIN,
    signature,
  };
}

/** Who counts, and who wins; null when that isn't final. */
async function result(
  bids: NameBid[],
  {
    rules = terms,
    unread = [],
    upTo = NOW,
  }: { rules?: AuctionTerms; unread?: UnreadBid[]; upTo?: number | null } = {}
) {
  const auction = { name: 'spare', terms: rules };
  const read = await countBids(auction, { bids, unread }, upTo);
  if (!read.final) return null;
  const { winner } = auctionState(rules, read.bids, Infinity, 'spare');
  return {
    counted: read.bids.map((one) => one.bidder),
    winner: winner?.bidder ?? null,
  };
}

describe('the bids of an auction', () => {
  it('count when a block had them within ten minutes', async () => {
    const bids = [bid('Ann', 12, 10), bid('Bo', 20, 50, 50 + GRACE)];
    expect(await result(bids)).toEqual({
      counted: ['Ann', 'Bo'],
      winner: 'Bo',
    });
  });

  it("don't count when the chain had them later than they claim", async () => {
    // Dated inside the auction, sent two hours after it ended.
    const bids = [bid('Ann', 12, 10), bid('Mal', 20, 50, 180)];
    expect(await result(bids)).toEqual({ counted: ['Ann'], winner: 'Ann' });
  });

  it('are told apart by who published them: anyone can take an identifier', async () => {
    const bids = [
      bid('Ann', 12, 10, 11, 'AAA111'),
      bid('Mal', 20, 50, 180, 'AAA111'),
    ];
    expect(await result(bids)).toEqual({ counted: ['Ann'], winner: 'Ann' });
  });

  it('are left out however many are late', async () => {
    const late = [1, 2, 3, 4, 5, 6].map((n) =>
      bid(`Mal${n}`, 10 + n * 10, 40 + n, 180)
    );
    expect(await result([bid('Ann', 12, 10), ...late])).toEqual({
      counted: ['Ann'],
      winner: 'Ann',
    });
  });

  it("don't win after the end because a late one had moved it", async () => {
    const rules = { ...terms, extendMinutes: 5 };
    const bids = [
      bid('Ann', 12, 10),
      // Dated just before the end, so that the next one, three minutes after
      // it, seemed to be in time.
      bid('Mal', 13, END - 1, 180),
      bid('Mal', 14, END + 3, END + 4, 'MMM222'),
    ];
    expect(await result(bids, { rules })).toMatchObject({ winner: 'Ann' });
  });

  it("aren't kept from the reserve by a late one", async () => {
    const rules = { ...terms, reserve: 20 };
    const bids = [bid('Mal', 19.9, 30, 180), bid('Ann', 20, 40)];
    expect(await result(bids, { rules })).toMatchObject({ winner: 'Ann' });
  });

  it("aren't final before the node has every block one can be in", async () => {
    const bids = [bid('Ann', 12, 10)];
    const last = T0 + (END + GRACE) * MIN;
    expect(await result(bids, { upTo: last - 1 })).toBeNull();
    expect(await result(bids, { upTo: null })).toBeNull();
    expect(await result(bids, { upTo: last })).toMatchObject({ winner: 'Ann' });
    // A late bid had moved the end.
    const rules = { ...terms, extendMinutes: 5 };
    bids.push(bid('Bo', 20, END - 1));
    expect(await result(bids, { rules, upTo: last + 4 * MIN - 1 })).toBeNull();
    expect(await result(bids, { rules, upTo: last + 4 * MIN })).toMatchObject({
      winner: 'Bo',
    });
  });

  it('count while they wait for a block that can still be in time', async () => {
    const auction = { name: 'spare', terms };
    const read = { bids: [bid('Bo', 20, 30, null)], unread: [] };
    const counted = async (minute: number) =>
      (await countBids(auction, read, T0 + minute * MIN)).bids.length;
    expect(await counted(30 + GRACE - 0.1)).toBe(1);
    expect(await counted(30 + GRACE)).toBe(0);
  });

  it('leave out one placed here that never got into a block', async () => {
    const mine: NameBid = {
      id: 'q-store-namebid-AUCxxxx1-MINE11',
      bidder: 'Me',
      amount: 20,
      created: T0 + 50 * MIN,
      unlisted: true,
    };
    const bids = [bid('Ann', 12, 10), mine];
    // The node is behind: it may be in a block it doesn't have.
    expect(await result(bids, { upTo: T0 + 55 * MIN })).toBeNull();
    expect(await result(bids)).toEqual({ counted: ['Ann'], winner: 'Ann' });
  });

  it("can't be told when the node can't say, and are asked for again", async () => {
    const bids = [bid('Ann', 12, 10), bid('Mal', 20, 50, 180)];
    chain.away.add('Mal-Mal');
    expect(await result(bids)).toBeNull();
    chain.away.clear();
    expect(await result(bids)).toEqual({ counted: ['Ann'], winner: 'Ann' });
    // A search row that names no transaction.
    const [row] = [{ ...bid('Bo', 30, 20), signature: undefined }];
    expect(await result([row])).toBeNull();
  });

  it('are left out once the node has dropped them, as it does after a day in no block', async () => {
    const dropped = bid('Bo', 20, 50, null);
    const bids = [bid('Ann', 12, 10), dropped];
    chain.txs.delete('Bo-Bo');
    const after = (hours: number) => ({
      upTo: dropped.created + hours * 60 * MIN,
    });
    // Sooner than that, it is odd that the node doesn't know it.
    expect(await result(bids, after(22))).toBeNull();
    const ann = { counted: ['Ann'], winner: 'Ann' };
    expect(await result(bids, after(24))).toEqual(ann);
    // The same for one that never gave its amount.
    const { bidder, created, signature } = dropped;
    const unread = [{ bidder, created, signature }];
    const upTo = terms.end + UNREAD_WAIT_MS - 1;
    expect(await result([bids[0]], { unread, upTo })).toEqual(ann);
  });

  describe('one whose amount the node has not got', () => {
    const missing = (at: number, block: number | null = at + 1) => {
      const { bidder, created, signature } = bid('Bo', 1, at, block);
      return [{ bidder, created, signature }];
    };

    it('keeps the result open for a day', async () => {
      const bids = [bid('Ann', 12, 10)];
      const unread = missing(50);
      expect(await result(bids, { unread })).toBeNull();
      expect(
        await result(bids, { unread, upTo: terms.end + UNREAD_WAIT_MS - 1 })
      ).toBeNull();
      // Nobody can keep an auction from ending for good.
      expect(
        await result(bids, { unread, upTo: terms.end + UNREAD_WAIT_MS })
      ).toEqual({ counted: ['Ann'], winner: 'Ann' });
    });

    it("doesn't when it can't count whatever it is", async () => {
      const bids = [bid('Ann', 12, 10)];
      const ann = { counted: ['Ann'], winner: 'Ann' };
      expect(await result(bids, { unread: missing(-1) })).toEqual(ann);
      expect(await result(bids, { unread: missing(END + 1) })).toEqual(ann);
      expect(await result(bids, { unread: missing(50, 180) })).toEqual(ann);
    });
  });
});
