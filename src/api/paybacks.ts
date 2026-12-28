/**
 * Sending the price of a gift back. The recipient buys the name at that price
 * (api/gifts.ts), and the giver returns it with a plain payment, which doesn't
 * say what it is for. So all of a giver's gifts are looked at together: one
 * purchase belongs to one gift, and one payment settles one purchase.
 */
import { base58Encode } from '../utils/base58';
import { hubMessage, isHubDecline, isHubTimeout } from '../utils/hubErrors';
import { fromAtomic, toAtomic } from '../utils/sellNameTx';
import type { Gift } from './gifts';
import { coreText } from './signedSale';

/**
 * What became of a gift's price:
 * - none: the recipient hasn't bought the name with this gift;
 * - due: they paid it, and it wasn't sent back;
 * - sent: it was sent back;
 * - unknown: the node couldn't say.
 */
export type Payback = 'none' | 'due' | 'sent' | 'unknown';

const PAGE = 100;
/** The furthest back the node is searched; what lies beyond is unknown. */
const MAX_PAGES = 20;
/** How far apart the clocks of two computers may be. */
const CLOCK_MARGIN_MS = 60 * 60_000;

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
      (one) =>
        !found.has(one) &&
        tx.name === one.pkg.transferName &&
        tx.creatorAddress === one.pkg.transferee.address &&
        tx.seller === one.pkg.transferor.address &&
        isAmount(tx, one) &&
        tx.timestamp >= one.tx.timestamp - CLOCK_MARGIN_MS
    );
    if (gift) found.set(gift, tx);
  }
  return found;
}

/** The gift each payment of this session was made for, by signature. */
const sentFor = new Map<string, string>();

/** The gifts whose price a payment sent back, the oldest purchase first. */
function matchPayments(
  purchases: Map<Gift, ChainTx>,
  payments: ChainTx[]
): Set<Gift> {
  const settled = new Set<Gift>();
  const settles = (tx: ChainTx, gift: Gift, purchase: ChainTx) =>
    !settled.has(gift) &&
    tx.recipient === gift.pkg.transferee.address &&
    isAmount(tx, gift) &&
    // Sent after the purchase; either computer's clock may be wrong.
    (tx.timestamp >= purchase.timestamp ||
      (tx.blockHeight ?? Infinity) > (purchase.blockHeight ?? Infinity));
  const byAge = [...purchases].sort(
    ([, a], [, b]) => a.timestamp - b.timestamp
  );
  const known = (tx: ChainTx) => sentFor.has(tx.signature);
  const txs = inOrder(payments);
  for (const tx of [...txs.filter(known), ...txs.filter((tx) => !known(tx))]) {
    const open = byAge.filter(([gift, purchase]) =>
      settles(tx, gift, purchase)
    );
    const [gift] =
      open.find(
        ([one]) => one.pkg.packageIdentifier === sentFor.get(tx.signature)
      ) ??
      open[0] ??
      [];
    if (gift) settled.add(gift);
  }
  return settled;
}

/** What became of the price of each of a giver's gifts. */
export async function fetchPaybacks(
  gifts: readonly Gift[]
): Promise<Map<Gift, Payback>> {
  const paybacks = new Map<Gift, Payback>(
    gifts.map((gift) => [gift, 'unknown'])
  );
  if (gifts.length === 0) return paybacks;
  const giver = gifts[0].pkg.transferor.address;
  const oldest = (times: number[]) => Math.min(...times) - CLOCK_MARGIN_MS;
  try {
    const purchases = matchPurchases(
      gifts,
      await searchBack(
        'BUY_NAME',
        giver,
        oldest(gifts.map((gift) => gift.tx.timestamp))
      )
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
    const settled = matchPayments(
      purchases,
      [...waiting, ...inBlocks].filter((tx) => tx.creatorAddress === giver)
    );
    for (const gift of purchases.keys())
      paybacks.set(gift, settled.has(gift) ? 'sent' : 'due');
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

/**
 * Sends the price of a gift back to its recipient, once the node says that it
 * is due. `gifts` are all the giver made.
 */
export async function payGiftBack(
  gift: Gift,
  gifts: readonly Gift[]
): Promise<PaybackOutcome> {
  const payback = (await fetchPaybacks(gifts)).get(gift);
  if (payback === 'sent') return { kind: 'already' };
  if (payback !== 'due') return { kind: 'unchecked' };
  try {
    const answer = (await qortalRequest({
      action: 'SEND_COIN',
      coin: 'QORT',
      recipient: gift.pkg.transferee.address,
      amount: fromAtomic(gift.tx.amount),
    })) as { signature?: unknown; error?: unknown } | null;
    if (typeof answer?.signature === 'string') {
      sentFor.set(answer.signature, gift.pkg.packageIdentifier);
      return { kind: 'sent' };
    }
    // Hub hands the node's refusal back as an answer.
    return answer?.error !== undefined
      ? { kind: 'failed', message: hubMessage(answer) }
      : { kind: 'unanswered' };
  } catch (error) {
    if (isHubDecline(error)) return { kind: 'declined' };
    if (isHubTimeout(error)) return { kind: 'unanswered' };
    return { kind: 'failed', message: hubMessage(error) };
  }
}
