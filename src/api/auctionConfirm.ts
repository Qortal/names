/**
 * Which bids count, by the chain. A bid's time is the one its publisher
 * signed into the transaction, and Core accepts times up to a day old, so
 * someone signing their own transactions could date a bid before it was
 * placed (even before the end, after the auction closed). Its block can't be
 * backdated: as in Q-Shop, a bid counts only if a block had it within
 * CONFIRM_GRACE_MS of the time it claims.
 *
 * Every bid that counts is checked, not only the leading one: a late one
 * below it can have moved the end, or kept an honest one out. And until the
 * node has a block from CONFIRM_GRACE_MS after the end, it can still get a bid
 * that counts, so no result is final before that. Where the node can't say,
 * the result can't be told, as a name isn't handed over by a guess.
 *
 * Calls: each such bid's transaction and its block, once.
 */
import { auctionState } from '../utils/auctionRules';
import { within } from '../utils/within';
import type { NameAuction, NameBid, UnreadBid } from './auctions';
import { limiter } from './names';
import { findTx } from './publishes';

export const CONFIRM_GRACE_MS = 10 * 60_000;
/**
 * A bid whose amount no node gives keeps the result open for this long after
 * the end, and no longer: nobody can keep an auction from ending for good.
 */
export const UNREAD_WAIT_MS = 86_400_000;
/**
 * Core drops a transaction that no block took in 24 hours, while searches
 * still list its bid. An hour less here, as its last block is a little behind
 * its clock.
 */
const DROPPED_AFTER_MS = 23 * 3_600_000;
/** The bids are shown without waiting longer for what the chain says of one. */
const CHECK_WAIT_MS = 5_000;

const blocks = new Map<number, Promise<number>>();
const queue = limiter(6);

/** A block's time. Throws when the node can't say. */
function blockTime(height: number): Promise<number> {
  let hit = blocks.get(height);
  if (!hit) {
    hit = queue(async () => {
      const res = await fetch(`/blocks/byheight/${height}`);
      const block = (await res.json()) as { timestamp?: unknown } | null;
      if (!res.ok || typeof block?.timestamp !== 'number')
        throw new Error(`blocks/byheight failed: ${res.status}`);
      return block.timestamp;
    });
    blocks.set(height, hit);
    hit.catch(() => blocks.delete(height));
  }
  return hit;
}

export function resetConfirmCaches(): void {
  blocks.clear();
}

/** Anyone can publish under an identifier, so a bid is its publisher's too. */
export const isSameBid = (
  a: Pick<NameBid, 'id' | 'bidder'>,
  b: Pick<NameBid, 'id' | 'bidder'>
): boolean => a.id === b.id && a.bidder === b.bidder;

/** Whether a block had it in time; null when that can't be told (yet). */
async function wasInTime(
  bid: Pick<NameBid, 'created' | 'signature' | 'unlisted'>,
  upTo: number | null
): Promise<boolean | null> {
  const limit = bid.created + CONFIRM_GRACE_MS;
  try {
    if (!bid.unlisted) {
      if (!bid.signature) return null;
      const tx = await findTx(bid.signature);
      if (tx?.blockHeight !== undefined)
        return (await blockTime(tx.blockHeight)) <= limit;
      // Unknown any sooner, it wasn't dropped: the node can't say.
      if (!tx && (upTo === null || upTo < bid.created + DROPPED_AFTER_MS))
        return null;
    }
    // In no block: the next one comes after the node's last.
    return upTo !== null && upTo >= limit ? false : null;
  } catch (error) {
    console.error(error);
    return null;
  }
}

export interface CountedBids {
  /** Without those the chain had later than they claim. */
  bids: NameBid[];
  /** Those whose amounts the node hasn't got, and that could count. */
  unread: UnreadBid[];
  /** It ended, and each of these was in time: no other one can count now. */
  final: boolean;
}

/**
 * What the chain says of an auction's bids. `upTo` is when the node's last
 * block was made, asked for before the bids were read, so that nothing from
 * up to then is missing in them; null when it couldn't say. Each bid left out
 * can let others in, so this goes on until every bid that counts is checked.
 */
export async function countBids(
  { name, terms }: Pick<NameAuction, 'name' | 'terms'>,
  read: { bids: readonly NameBid[]; unread: readonly UnreadBid[] },
  upTo: number | null
): Promise<CountedBids> {
  let bids = [...read.bids];
  const answers = new Map<UnreadBid, boolean | null>();
  for (;;) {
    // The bids that count, and the end, are the same whatever the time is.
    const state = auctionState(terms, bids, 0, name);
    const accepted = state.accepted as NameBid[];
    const candidates = read.unread.filter(
      (bid) => bid.created >= terms.start && bid.created <= state.end
    );
    const open = [...accepted, ...candidates].filter(
      (bid) => !answers.has(bid)
    );
    if (!open.length) {
      const unread = candidates.filter((bid) => answers.get(bid) !== false);
      const isPast = (ms: number) => upTo !== null && upTo >= state.end + ms;
      return {
        bids,
        unread,
        final:
          isPast(CONFIRM_GRACE_MS) &&
          accepted.every((bid) => answers.get(bid)) &&
          (!unread.length || isPast(UNREAD_WAIT_MS)),
      };
    }
    await Promise.all(
      open.map(async (bid) =>
        answers.set(
          bid,
          await within(wasInTime(bid, upTo), CHECK_WAIT_MS, null)
        )
      )
    );
    bids = bids.filter((bid) => answers.get(bid) !== false);
  }
}
