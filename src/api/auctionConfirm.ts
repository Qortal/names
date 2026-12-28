/**
 * Which bids of an ended auction count, by the chain. A bid's time is the one
 * its publisher signed into the transaction, and Core accepts times up to a
 * day old, so someone signing their own transactions could date a bid before
 * it was placed (even before the end, after the auction closed). Its block
 * can't be backdated: as in Q-Shop, a bid counts only if a block had it
 * within CONFIRM_GRACE_MS of the time it claims.
 *
 * Every bid that counts is checked, not only the winner's: a late one below
 * it can have moved the end, or kept an honest one out. Where the node can't
 * say, the result can't be told, as a name isn't handed over by a guess.
 *
 * Calls, for an ended auction that is open: each such bid's transaction and
 * its block, once.
 */
import {
  auctionState,
  type AuctionTerms,
  type Bid,
} from '../utils/auctionRules';
import type { NameBid, UnreadBid } from './auctions';
import { lastBlockTime } from './nameActions';
import { fetchPublishTx } from './publishes';

export const CONFIRM_GRACE_MS = 10 * 60_000;
/**
 * A bid whose amount no node gives keeps the result open for this long after
 * the end, and no longer: nobody can keep an auction from ending for good.
 */
export const UNREAD_WAIT_MS = 86_400_000;

const blocks = new Map<number, Promise<number>>();

/** A block's time. Throws when the node can't say. */
function blockTime(height: number): Promise<number> {
  let hit = blocks.get(height);
  if (!hit) {
    hit = (async () => {
      const res = await fetch(`/blocks/byheight/${height}`);
      const block = (await res.json()) as { timestamp?: unknown } | null;
      if (!res.ok || typeof block?.timestamp !== 'number')
        throw new Error(`blocks/byheight failed: ${res.status}`);
      return block.timestamp;
    })();
    blocks.set(height, hit);
    hit.catch(() => blocks.delete(height));
  }
  return hit;
}

/** Bids shown to be late: they stay so. */
const late = new Set<string>();
/** Anyone can publish under an identifier, so a bid is its publisher's too. */
const keyOf = (bid: Pick<Bid, 'id' | 'bidder'>) => `${bid.bidder}\0${bid.id}`;

export const isSameBid = (
  a: Pick<Bid, 'id' | 'bidder'>,
  b: Pick<Bid, 'id' | 'bidder'>
): boolean => keyOf(a) === keyOf(b);

/** Whether the chain is known to have had it too late. */
export const isLateBid = (bid: Bid): boolean => late.has(keyOf(bid));

export function resetConfirmCaches(): void {
  blocks.clear();
  late.clear();
}

/** Whether a block had it in time; null when that can't be told (yet). */
async function wasInTime(
  bid: Pick<NameBid, 'created' | 'signature' | 'unlisted'>
): Promise<boolean | null> {
  const limit = bid.created + CONFIRM_GRACE_MS;
  try {
    if (!bid.unlisted) {
      if (!bid.signature) return null;
      const { blockHeight } = await fetchPublishTx(bid.signature);
      if (blockHeight !== undefined)
        return (await blockTime(blockHeight)) <= limit;
    }
    // In no block: the next one comes after the node's last.
    return (await lastBlockTime()) < limit ? null : false;
  } catch (error) {
    console.error(error);
    return null;
  }
}

/**
 * An ended auction's bids without those the chain had later than they claim,
 * or null when the result can't be told yet. Each one left out can let
 * others in, so this goes on until every bid that counts was in time.
 */
export async function bidsOnChain(
  terms: AuctionTerms,
  read: { bids: readonly NameBid[]; unread: readonly UnreadBid[] },
  seller: string,
  now: number
): Promise<NameBid[] | null> {
  let bids = [...read.bids];
  const inTime = new Set<Bid>();
  for (;;) {
    const { accepted, end } = auctionState(terms, bids, now, seller);
    const open = (accepted as NameBid[]).filter((bid) => !inTime.has(bid));
    if (!open.length) {
      if (now >= end + UNREAD_WAIT_MS) return bids;
      const candidates = read.unread.filter(
        (bid) => bid.created >= terms.start && bid.created <= end
      );
      const answers = await Promise.all(candidates.map(wasInTime));
      return answers.every((answer) => answer === false) ? bids : null;
    }
    const answers = await Promise.all(open.map(wasInTime));
    const tooLate = open.filter((_bid, i) => answers[i] === false);
    if (!tooLate.length && answers.includes(null)) return null;
    open.forEach((bid, i) => answers[i] && inTime.add(bid));
    tooLate.forEach((bid) => late.add(keyOf(bid)));
    bids = bids.filter((bid) => !tooLate.includes(bid));
  }
}
