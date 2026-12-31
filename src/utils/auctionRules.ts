/**
 * Name auctions as Q-Shop runs them (src/api/auctions.ts reads and publishes
 * the listings and bids). There is no auctioneer: everyone works out
 * the same result from the same bids with these rules, so they must stay
 * exactly Q-Shop's (its src/auctions/rules.ts), or the two apps would show
 * different results for one auction.
 *
 * - Only what Core vouches for counts: who published a bid (its name) and
 *   when (Core's `created`). A bid changed after it was placed doesn't count,
 *   nor one by the seller, one before the start or after the end, one over
 *   MAX_BID, or one the seller voided.
 * - Bids are taken in the order they were placed. Each must reach the
 *   minimum at that moment: the starting bid, then the leading bid plus a
 *   step that grows with the price.
 * - A bid in the last `extendMinutes` moves the end to that many minutes
 *   after it, so an auction can't be sniped. 0 turns this off.
 * - A bid at or above the buy-now price wins at once.
 * - At the end the leading bid wins, if it reaches the reserve (when there
 *   is one).
 */

export interface AuctionTerms {
  v: 1;
  /** When bidding opens (ms). */
  start: number;
  /** When it closes, before any extension (ms). */
  end: number;
  /** The lowest first bid, in QORT. */
  startingBid: number;
  /** The least the seller sells for, in QORT; none: any bid wins. */
  reserve?: number;
  /** A bid of at least this wins at once, in QORT. */
  buyNow?: number;
  /** Late bids move the end this many minutes past them; 0: off. */
  extendMinutes: number;
  /** Bids the seller voided (their ids). */
  voided?: string[];
}

export interface Bid {
  /** Its QDN identifier. */
  id: string;
  /** The name that published it. */
  bidder: string;
  amount: number;
  /** Core's time for it (ms). */
  created: number;
  /** Changed since it was placed: it doesn't count. */
  edited?: boolean;
}

export type AuctionPhase = 'upcoming' | 'live' | 'ended';

export interface AuctionState {
  phase: AuctionPhase;
  /** When it ends (or ended), with every extension and a buy-now. */
  end: number;
  /** The bids that count, in the order they were placed. */
  accepted: Bid[];
  /** The leading bid. */
  high: Bid | null;
  /** The least the next bid can be. */
  minNext: number;
  /** A buy-now bid ended it. */
  boughtNow: boolean;
  /** The leading bid reaches the reserve (true when there is none). */
  reserveMet: boolean;
  /** Who won, once it ended (null: no bids, or the reserve wasn't met). */
  winner: Bid | null;
}

const EPSILON = 1e-9;

/** The most a bid can be; a higher one doesn't count. */
export const MAX_BID = 10_000_000;
/** Late bids move the end this many minutes by default. */
export const DEFAULT_EXTEND_MINUTES = 5;
/** The choices a seller has for that (0: off). */
export const EXTEND_CHOICES = [0, 2, 5, 10] as const;
/** An auction runs at most this many days. */
export const MAX_AUCTION_DAYS = 60;

/** QORT amounts kept to 8 decimals, as payments are. */
export function roundQort(value: number): number {
  return Math.round(value * 1e8) / 1e8;
}

/** An amount as Q-Shop writes it into metadata: plain decimals, no trailing zeros. */
export function amountString(value: number): string {
  return roundQort(value)
    .toFixed(8)
    .replace(/\.?0+$/, '');
}

/** The least a bid must beat the leading one by. */
export function bidStep(high: number): number {
  if (high < 1) return 0.01;
  if (high < 10) return 0.1;
  if (high < 100) return 0.5;
  if (high < 1000) return 1;
  if (high < 10000) return 5;
  return 10;
}

/** The least the next bid can be after `high` (none yet: the starting bid). */
export function minimumBid(
  terms: Pick<AuctionTerms, 'startingBid'>,
  high: number | null
): number {
  if (high === null) return roundQort(terms.startingBid);
  return roundQort(high + bidStep(high));
}

const positive = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value) && value > 0;

/** The result so far. `seller`'s own bids never count. */
export function auctionState(
  terms: AuctionTerms,
  bids: readonly Bid[],
  now: number,
  seller: string
): AuctionState {
  const ordered = [...bids].sort(
    (a, b) => a.created - b.created || a.id.localeCompare(b.id)
  );
  const voided = new Set(terms.voided ?? []);
  const extendMs = terms.extendMinutes * 60_000;
  let end = terms.end;
  let high: Bid | null = null;
  let boughtNow = false;
  const accepted: Bid[] = [];
  for (const bid of ordered) {
    if (
      bid.edited ||
      bid.bidder === seller ||
      !positive(bid.amount) ||
      bid.amount > MAX_BID ||
      voided.has(bid.id)
    )
      continue;
    if (bid.created < terms.start || bid.created > end) continue;
    if (bid.amount + EPSILON < minimumBid(terms, high ? high.amount : null))
      continue;
    accepted.push(bid);
    high = bid;
    if (terms.buyNow !== undefined && bid.amount + EPSILON >= terms.buyNow) {
      boughtNow = true;
      end = bid.created;
      break;
    }
    if (extendMs > 0 && bid.created >= end - extendMs)
      end = bid.created + extendMs;
  }
  const phase: AuctionPhase =
    now < terms.start ? 'upcoming' : now < end && !boughtNow ? 'live' : 'ended';
  const reserveMet =
    terms.reserve === undefined ||
    (high !== null && high.amount + EPSILON >= terms.reserve);
  return {
    phase,
    end,
    accepted,
    high,
    minNext: minimumBid(terms, high ? high.amount : null),
    boughtNow,
    reserveMet,
    winner: phase === 'ended' && high && reserveMet ? high : null,
  };
}

/** An auction's phase from its terms only, before its bids are read. */
export function scheduledPhase(
  terms: Pick<AuctionTerms, 'start' | 'end'>,
  now: number
): AuctionPhase {
  if (now < terms.start) return 'upcoming';
  if (now < terms.end) return 'live';
  return 'ended';
}

/** What is wrong with an auction's terms (Q-Shop's checks, in its order). */
export type TermsProblem =
  | 'starting_bid'
  | 'too_high'
  | 'end_before_start'
  | 'end_past'
  | 'too_long'
  | 'reserve_low'
  | 'buy_now_low'
  | 'buy_now_reserve';

/** The first problem with the terms, or null when they can be listed. */
export function auctionTermsProblem(
  terms: Pick<
    AuctionTerms,
    'start' | 'end' | 'startingBid' | 'reserve' | 'buyNow'
  >,
  now: number
): TermsProblem | null {
  if (!positive(terms.startingBid)) return 'starting_bid';
  if (
    terms.startingBid > MAX_BID ||
    (terms.reserve ?? 0) > MAX_BID ||
    (terms.buyNow ?? 0) > MAX_BID
  )
    return 'too_high';
  if (!(terms.end > terms.start)) return 'end_before_start';
  if (terms.end <= now) return 'end_past';
  if (terms.end - terms.start > MAX_AUCTION_DAYS * 86_400_000)
    return 'too_long';
  if (
    terms.reserve !== undefined &&
    terms.reserve > 0 &&
    terms.reserve < terms.startingBid
  )
    return 'reserve_low';
  if (
    terms.buyNow !== undefined &&
    terms.buyNow > 0 &&
    terms.buyNow <= terms.startingBid
  )
    return 'buy_now_low';
  if (
    terms.buyNow !== undefined &&
    terms.buyNow > 0 &&
    terms.reserve !== undefined &&
    terms.reserve > 0 &&
    terms.buyNow < terms.reserve
  )
    return 'buy_now_reserve';
  return null;
}
