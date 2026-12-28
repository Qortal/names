/**
 * Sending the price of a gift back. The recipient buys the name at that price
 * (api/gifts.ts), and the giver returns it with a plain payment, which doesn't
 * say what it is for. So all of a giver's gifts are looked at together: one
 * purchase belongs to one gift, and one payment settles one purchase. They may
 * also have bought the name in a public sale at the same price, which isn't
 * sent back: it was the gift only when a block has the gift's own sale.
 */
import { base58Encode } from '../utils/base58';
import { hubMessage, isHubDecline, isHubTimeout } from '../utils/hubErrors';
import { fromAtomic, toAtomic, TX_EXPIRY_MS } from '../utils/sellNameTx';
import {
  CLOCK_MARGIN_MS,
  giftId,
  isNamed,
  loadGifts,
  type Gift,
  type GiftRow,
} from './gifts';
import { coreText, isSaleUsed } from './signedSale';

/**
 * What became of a gift's price:
 * - none: the recipient hasn't bought the name with this gift;
 * - due: they paid it, and it wasn't sent back;
 * - sent: it was sent back;
 * - unknown: the node couldn't say, or Qortal didn't say whether it sent it.
 */
export type Payback = 'none' | 'due' | 'sent' | 'unknown';

const PAGE = 100;
/** The furthest back the node is searched; what lies beyond is unknown. */
const MAX_PAGES = 20;

interface ChainTx {
  signature: string;
  timestamp: number;
  /** Missing while no block has it. */
  blockHeight?: number;
  creatorAddress: string;
  /** Who gets a payment. */
  recipient?: string;
  /** Whom a name is bought from. */
  seller?: string;
  name?: string;
  amount: string;
}

async function readTxs(url: string): Promise<ChainTx[]> {
  const rows: unknown = JSON.parse(await coreText(url));
  if (!Array.isArray(rows)) throw new Error('transactions: unexpected answer');
  return rows as ChainTx[];
}

/** An address's transactions of a type that are in a block, back to `since`. */
async function searchBack(
  txType: 'BUY_NAME' | 'PAYMENT',
  address: string,
  since: number
): Promise<ChainTx[]> {
  const found: ChainTx[] = [];
  for (let page = 0; page < MAX_PAGES; page++) {
    const rows = await readTxs(
      `/transactions/search?txType=${txType}&address=${encodeURIComponent(address)}&confirmationStatus=CONFIRMED&limit=${PAGE}&offset=${page * PAGE}&reverse=true`
    );
    found.push(...rows);
    if (rows.length < PAGE || rows[rows.length - 1].timestamp < since)
      return found;
  }
  throw new Error(`transactions/search: too many since ${since}`);
}

/** Each transaction once, oldest first. */
function inOrder(txs: ChainTx[]): ChainTx[] {
  const bySignature = new Map(txs.map((tx) => [tx.signature, tx]));
  return [...bySignature.values()].sort((a, b) => a.timestamp - b.timestamp);
}

const isAmount = (tx: ChainTx, gift: Gift) =>
  toAtomic(Number(tx.amount)) === gift.tx.amount;

/** Whether they may have bought the name with this gift. */
const isPurchaseOf = (tx: ChainTx, gift: Gift) =>
  tx.name === gift.pkg.transferName &&
  tx.creatorAddress === gift.pkg.transferee.address &&
  tx.seller === gift.pkg.transferor.address &&
  isAmount(tx, gift) &&
  tx.timestamp >= gift.tx.timestamp - CLOCK_MARGIN_MS;

/** The purchase made with each gift: the newest offer of the name before it. */
function matchPurchases(
  gifts: readonly Gift[],
  purchases: ChainTx[]
): Map<Gift, ChainTx> {
  const found = new Map<Gift, ChainTx>();
  const newestFirst = [...gifts].sort(
    (a, b) => b.tx.timestamp - a.tx.timestamp
  );
  for (const tx of inOrder(purchases)) {
    const gift = newestFirst.find(
      (one) => !found.has(one) && isPurchaseOf(tx, one)
    );
    if (gift) found.set(gift, tx);
  }
  return found;
}

/** Each payment of this session, by signature, and the gift it was made for. */
const sentHere = new Map<string, { tx: ChainTx; giftId: string }>();
/** The gifts whose payment was asked for in this session without an answer, and when. */
const unanswered = new Map<string, number>();
/** One that went out all the same has reached the node by then. */
const LOOK_FOR_MS = 15 * 60_000;

/** Whether a payment for it may still be on its way. */
const isAwaited = (gift: Gift) =>
  Date.now() < (unanswered.get(giftId(gift)) ?? -Infinity) + LOOK_FOR_MS;

export function resetPaybacks(): void {
  sentHere.clear();
  unanswered.clear();
}

/** Whether the payment came after the purchase. A clock may be wrong, so their blocks say it. */
const isLater = (payment: ChainTx, purchase: ChainTx) =>
  payment.blockHeight === undefined ||
  purchase.blockHeight === undefined ||
  (payment.blockHeight === purchase.blockHeight
    ? payment.timestamp >= purchase.timestamp
    : payment.blockHeight > purchase.blockHeight);

/** The payment that sent the price of a gift back, the oldest purchase first. */
function matchPayments(
  purchases: Map<Gift, ChainTx>,
  payments: ChainTx[]
): Map<Gift, ChainTx> {
  const settled = new Map<Gift, ChainTx>();
  const settles = (tx: ChainTx, gift: Gift, purchase: ChainTx) =>
    !settled.has(gift) &&
    tx.recipient === gift.pkg.transferee.address &&
    isAmount(tx, gift) &&
    isLater(tx, purchase);
  const byAge = [...purchases].sort(
    ([, a], [, b]) => a.timestamp - b.timestamp
  );
  const known = (tx: ChainTx) => sentHere.has(tx.signature);
  const txs = inOrder(payments);
  for (const tx of [...txs.filter(known), ...txs.filter((tx) => !known(tx))]) {
    const open = byAge.filter(([gift, purchase]) =>
      settles(tx, gift, purchase)
    );
    const [gift] =
      open.find(
        ([one]) => giftId(one) === sentHere.get(tx.signature)?.giftId
      ) ??
      open[0] ??
      [];
    if (gift) settled.set(gift, tx);
  }
  return settled;
}

/**
 * What became of the price of each of a giver's gifts. `unopened` are their
 * packages that can't be read now: a payment may have been for one of those.
 */
export async function fetchPaybacks(
  gifts: readonly Gift[],
  unopened: readonly GiftRow[] = []
): Promise<Map<Gift, Payback>> {
  const paybacks = new Map<Gift, Payback>(
    gifts.map((gift) => [gift, 'unknown'])
  );
  if (gifts.length === 0) return paybacks;
  const giver = gifts[0].pkg.transferor.address;
  const oldest = (times: number[]) => Math.min(...times) - CLOCK_MARGIN_MS;
  try {
    const bought = await searchBack(
      'BUY_NAME',
      giver,
      oldest(gifts.map((gift) => gift.tx.timestamp))
    );
    const used = await Promise.all(
      gifts.map(
        async (gift) =>
          bought.some((tx) => isPurchaseOf(tx, gift)) &&
          (await isSaleUsed(gift.tx))
      )
    );
    const purchases = matchPurchases(
      gifts.filter((_, i) => used[i]),
      bought
    );
    for (const gift of gifts)
      if (!purchases.has(gift)) paybacks.set(gift, 'none');
    if (purchases.size === 0) return paybacks;

    // Those no block has yet come first, as a search by address leaves them
    // out: one that gets into a block meanwhile is then in the second answer.
    const key = base58Encode(gifts[0].tx.ownerPublicKey);
    const waiting = await readTxs(
      `/transactions/unconfirmed?txType=PAYMENT&creator=${key}`
    );
    const inBlocks = await searchBack(
      'PAYMENT',
      giver,
      oldest([...purchases.values()].map((tx) => tx.timestamp))
    );
    // What this session sent counts until it runs out, also when this answer
    // comes from another node, which doesn't have it yet.
    const sent = [...sentHere.values()]
      .map(({ tx }) => tx)
      .filter((tx) => Date.now() < tx.timestamp + TX_EXPIRY_MS);
    const settled = matchPayments(
      purchases,
      [...sent, ...waiting, ...inBlocks].filter(
        (tx) => tx.creatorAddress === giver
      )
    );
    for (const gift of purchases.keys()) {
      const tx = settled.get(gift);
      const certain =
        !!tx &&
        (sentHere.get(tx.signature)?.giftId === giftId(gift) ||
          !unopened.some((row) => isNamed(row, gift.pkg.transferee.address)));
      if (tx) paybacks.set(gift, certain ? 'sent' : 'unknown');
      else paybacks.set(gift, isAwaited(gift) ? 'unknown' : 'due');
    }
  } catch (error) {
    console.error('Failed to check the payments for gifts', error);
  }
  return paybacks;
}

export type PaybackOutcome =
  | { kind: 'sent' }
  /** It went back before, from another device or app. */
  | { kind: 'already' }
  /** The node couldn't say whether it did, so nothing was sent. */
  | { kind: 'unchecked' }
  | { kind: 'declined' }
  /** No answer came: it may have been sent. */
  | { kind: 'unanswered' }
  | { kind: 'failed'; message: string };

/** What became of the gift's price, by what the node says right now. */
async function paybackNow(gift: Gift): Promise<Payback> {
  try {
    const { outgoing, unopened } = await loadGifts(gift.pkg.transferor.address);
    const paybacks = await fetchPaybacks(outgoing, unopened);
    const one = outgoing.find((made) => giftId(made) === giftId(gift));
    return (one && paybacks.get(one)) ?? 'unknown';
  } catch (error) {
    console.error('Failed to read the gifts', error);
    return 'unknown';
  }
}

/**
 * Sends the price of a gift back to its recipient, once the node says that it
 * is due.
 */
export async function payGiftBack(gift: Gift): Promise<PaybackOutcome> {
  const payback = await paybackNow(gift);
  if (payback === 'sent') return { kind: 'already' };
  if (payback !== 'due') return { kind: 'unchecked' };
  const noAnswer = (): PaybackOutcome => {
    unanswered.set(giftId(gift), Date.now());
    return { kind: 'unanswered' };
  };
  try {
    const answer = (await qortalRequest({
      action: 'SEND_COIN',
      coin: 'QORT',
      recipient: gift.pkg.transferee.address,
      amount: fromAtomic(gift.tx.amount),
    })) as { signature?: unknown; error?: unknown } | null;
    if (typeof answer?.signature === 'string') {
      const { signature } = answer;
      const tx: ChainTx = {
        signature,
        timestamp: Date.now(),
        creatorAddress: gift.pkg.transferor.address,
        recipient: gift.pkg.transferee.address,
        amount: String(fromAtomic(gift.tx.amount)),
      };
      sentHere.set(signature, { tx, giftId: giftId(gift) });
      return { kind: 'sent' };
    }
    // Hub hands the node's refusal back as an answer.
    return answer?.error !== undefined
      ? { kind: 'failed', message: hubMessage(answer) }
      : noAnswer();
  } catch (error) {
    if (isHubDecline(error)) return { kind: 'declined' };
    if (isHubTimeout(error)) return noAnswer();
    return { kind: 'failed', message: hubMessage(error) };
  }
}
