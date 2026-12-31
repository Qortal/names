import { describe, expect, it } from 'vitest';
import {
  amountString,
  auctionState,
  auctionTermsProblem,
  bidStep,
  MAX_AUCTION_DAYS,
  MAX_BID,
  minimumBid,
  scheduledPhase,
  type AuctionTerms,
  type Bid,
} from './auctionRules';

// The same cases as Q-Shop's rules, so both apps agree on every auction.
const MIN = 60_000;
const T0 = 1_800_000_000_000;
const terms: AuctionTerms = {
  v: 1,
  start: T0,
  end: T0 + 60 * MIN,
  startingBid: 10,
  extendMinutes: 5,
};
let n = 0;
const bid = (
  bidder: string,
  amount: number,
  at: number,
  extra: Partial<Bid> = {}
): Bid => ({ id: `b${++n}`, bidder, amount, created: T0 + at * MIN, ...extra });

describe('auction rules', () => {
  it('step up with the price, and start at the starting bid', () => {
    expect([0.5, 5, 50, 500, 5000, 50000].map(bidStep)).toEqual([
      0.01, 0.1, 0.5, 1, 5, 10,
    ]);
    expect(minimumBid(terms, null)).toBe(10);
    expect(minimumBid(terms, 10)).toBe(10.5);
    expect(minimumBid(terms, 0.3)).toBe(0.31);
  });

  it('take bids in the order they were placed, each reaching the minimum at that moment', () => {
    const state = auctionState(
      terms,
      [
        bid('Ann', 12, 10),
        bid('Bob', 9, 5),
        bid('Bob', 12.2, 20),
        bid('Cy', 15, 30),
        bid('Bob', 15, 31),
      ],
      T0 + 40 * MIN,
      'Seller'
    );
    // Bob's 9 is under the starting bid, his 12.2 under 12 + 0.5, and his
    // 15 doesn't beat Cy's 15.
    expect(state.accepted.map((b) => [b.bidder, b.amount])).toEqual([
      ['Ann', 12],
      ['Cy', 15],
    ]);
    expect(state.high?.bidder).toBe('Cy');
    expect(state.minNext).toBe(15.5);
    expect(state.phase).toBe('live');
    expect(state.winner).toBeNull();
  });

  it("leave out the seller's own bids, changed bids, and bids outside the window", () => {
    const state = auctionState(
      terms,
      [
        bid('Seller', 50, 10),
        bid('Ann', 20, 11, { edited: true }),
        bid('Bob', 30, -5),
        bid('Cy', 40, 61),
        bid('Dee', 11, 12),
      ],
      T0 + 70 * MIN,
      'Seller'
    );
    expect(state.accepted.map((b) => b.bidder)).toEqual(['Dee']);
    expect(state.phase).toBe('ended');
    expect(state.winner?.bidder).toBe('Dee');
  });

  it("move the end past a late bid, so it can't be sniped", () => {
    const late = bid('Ann', 10, 58);
    const later = bid('Bob', 11, 62);
    const state = auctionState(terms, [late, later], T0 + 64 * MIN, 'Seller');
    // Ann's bid at 58 moved the end to 63; Bob's at 62 counts and moves it to 67.
    expect(state.accepted).toEqual([late, later]);
    expect(state.end).toBe(T0 + 67 * MIN);
    expect(state.phase).toBe('live');
    expect(
      auctionState(
        { ...terms, extendMinutes: 0 },
        [late, later],
        T0 + 64 * MIN,
        'Seller'
      ).accepted
    ).toEqual([late]);
  });

  it('leave out voided bids, so the next bid wins, and bids over the cap', () => {
    const ann = bid('Ann', 20, 5);
    const bob = bid('Bob', 30, 6);
    const troll = bid('Troll', 20_000_000, 7);
    expect(
      auctionState(terms, [ann, bob, troll], T0 + 70 * MIN, 'Seller').winner
        ?.bidder
    ).toBe('Bob');
    expect(
      auctionState(
        { ...terms, voided: [bob.id] },
        [ann, bob, troll],
        T0 + 70 * MIN,
        'Seller'
      ).winner?.bidder
    ).toBe('Ann');
  });

  it('end at once with a buy-now bid, which wins', () => {
    const state = auctionState(
      { ...terms, buyNow: 100 },
      [bid('Ann', 20, 5), bid('Bob', 100, 10), bid('Cy', 150, 11)],
      T0 + 15 * MIN,
      'Seller'
    );
    expect(state.boughtNow).toBe(true);
    expect(state.phase).toBe('ended');
    expect(state.end).toBe(T0 + 10 * MIN);
    expect(state.winner?.bidder).toBe('Bob');
  });

  it("have no winner when the reserve isn't reached", () => {
    const withReserve = { ...terms, reserve: 50 };
    expect(
      auctionState(withReserve, [bid('Ann', 40, 10)], T0 + 70 * MIN, 'Seller')
    ).toMatchObject({ reserveMet: false, winner: null, phase: 'ended' });
    expect(
      auctionState(withReserve, [bid('Ann', 50, 10)], T0 + 70 * MIN, 'Seller')
        .winner?.bidder
    ).toBe('Ann');
    expect(auctionState(terms, [], T0 - MIN, 'Seller').phase).toBe('upcoming');
  });

  it('tell the phase from the terms alone', () => {
    expect(scheduledPhase(terms, T0 - 1)).toBe('upcoming');
    expect(scheduledPhase(terms, T0)).toBe('live');
    expect(scheduledPhase(terms, T0 + 60 * MIN)).toBe('ended');
  });
});

describe('Writing terms as Q-Shop does', () => {
  it('writes amounts as plain decimals', () => {
    expect(amountString(10)).toBe('10');
    expect(amountString(0.1)).toBe('0.1');
    expect(amountString(15.5)).toBe('15.5');
    expect(amountString(1e-8)).toBe('0.00000001');
    expect(amountString(2.123456789)).toBe('2.12345679');
  });

  it('checks the terms in Q-Shop’s order', () => {
    const now = 1_000_000;
    const ok = { start: now, end: now + 86_400_000, startingBid: 10 };
    expect(auctionTermsProblem(ok, now)).toBeNull();
    expect(auctionTermsProblem({ ...ok, startingBid: 0 }, now)).toBe(
      'starting_bid'
    );
    expect(auctionTermsProblem({ ...ok, buyNow: MAX_BID + 1 }, now)).toBe(
      'too_high'
    );
    expect(auctionTermsProblem({ ...ok, end: now }, now)).toBe(
      'end_before_start'
    );
    expect(
      auctionTermsProblem({ ...ok, start: now - 10, end: now - 5 }, now)
    ).toBe('end_past');
    expect(
      auctionTermsProblem(
        { ...ok, end: now + (MAX_AUCTION_DAYS + 1) * 86_400_000 },
        now
      )
    ).toBe('too_long');
    expect(auctionTermsProblem({ ...ok, reserve: 5 }, now)).toBe('reserve_low');
    expect(auctionTermsProblem({ ...ok, buyNow: 10 }, now)).toBe('buy_now_low');
    expect(auctionTermsProblem({ ...ok, reserve: 50, buyNow: 40 }, now)).toBe(
      'buy_now_reserve'
    );
    expect(
      auctionTermsProblem({ ...ok, reserve: 50, buyNow: 50 }, now)
    ).toBeNull();
  });
});
