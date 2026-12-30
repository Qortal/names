/**
 * A name sold to one buyer, as gifts (api/gifts.ts) and auctions
 * (api/auctionSale.ts) hand names over. Core's SELL_NAME names no buyer, so
 * the seller signs one without sending it (Hub's SIGN_TRANSACTION) and gives
 * it to the buyer privately. The buyer's app sends it when they are ready,
 * waits for its block (Core takes a BUY_NAME only once the sale is in one),
 * then buys the name at that price. For that block or so anyone else could
 * buy it first, paying the seller the same.
 *
 * Core takes a signed transaction into a block within 24 hours of its time
 * or never, and only once.
 */
import { base58Decode, base58Encode } from '../utils/base58';
import { hubKeepsPrice } from '../utils/hubPrice';
import {
  encodeSellName,
  fromAtomic,
  isSignedCopy,
  PUBLIC_KEY_LENGTH,
  REFERENCE_LENGTH,
  toAtomic,
  type SellNameTx,
} from '../utils/sellNameTx';
import {
  fetchNameState,
  fetchPrimaryName,
  isPrimaryLocked,
  type NameState,
} from './names';
import { findTx } from './publishes';

/** How often the buyer's app looks whether the sale is in a block yet, and for how long. */
export const LISTING_POLL_MS = 4_000;
export const LISTING_WAIT_MS = 10 * 60_000;

// ------------------------------------------------------------ Core reads

export async function coreText(url: string): Promise<string> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url.split('?')[0]} failed: ${res.status}`);
  return res.text();
}

/** A transaction type's fee, QORT × 10^8. */
export async function unitFeeAtomic(txType: string): Promise<bigint> {
  const fee = (
    await coreText(`/transactions/unitfee?txType=${encodeURIComponent(txType)}`)
  ).trim();
  if (!/^\d{1,15}$/.test(fee)) throw new Error('No fee');
  return BigInt(fee);
}

/** An address's QORT, QORT × 10^8. */
export async function balanceOf(address: string): Promise<bigint> {
  const balance = Number(
    await coreText(`/addresses/balance/${encodeURIComponent(address)}`)
  );
  if (!Number.isFinite(balance) || balance < 0) throw new Error('No balance');
  return toAtomic(balance);
}

interface WaitingTx {
  type: string;
  name?: string;
  amount?: string;
  fee: string;
}

/** What an account sent that no block has yet. */
async function waitingTxsOf(publicKey: string): Promise<WaitingTx[]> {
  const rows: unknown = JSON.parse(
    await coreText(
      `/transactions/unconfirmed?creator=${encodeURIComponent(publicKey)}`
    )
  );
  if (!Array.isArray(rows))
    throw new Error('transactions/unconfirmed: unexpected answer');
  return rows as WaitingTx[];
}

/** What they take from its QORT once a block has them, QORT × 10^8. */
function spentBy(txs: readonly WaitingTx[]): bigint {
  const atomic = (qort: string | undefined) => toAtomic(Number(qort) || 0);
  return txs.reduce(
    (sum, { type, amount, fee }) =>
      sum +
      atomic(fee) +
      (type === 'PAYMENT' || type === 'BUY_NAME' ? atomic(amount) : 0n),
    0n
  );
}

/** An account's public key and last reference, or null when Core has never seen it. */
export async function accountOf(
  address: string
): Promise<{ publicKey: string | null; reference: string | null } | null> {
  const res = await fetch(`/addresses/${encodeURIComponent(address)}`);
  const data = (await res.json().catch(() => null)) as {
    publicKey?: unknown;
    reference?: unknown;
    error?: unknown;
  } | null;
  // Core answers an address it has never seen with an error.
  if (data?.error !== undefined) return null;
  if (!res.ok || !data) throw new Error(`/addresses failed: ${res.status}`);
  return {
    publicKey:
      typeof data.publicKey === 'string' && data.publicKey
        ? data.publicKey
        : null,
    reference:
      typeof data.reference === 'string' && data.reference
        ? data.reference
        : null,
  };
}

/** Hub's reason, as an Error, a string or an object with one. */
export function messageOf(error: unknown): string {
  if (error instanceof Error) return error.message;
  if (typeof error === 'string') return error;
  const record = error as { message?: unknown; error?: unknown } | null;
  if (typeof record?.message === 'string') return record.message;
  if (typeof record?.error === 'string') return record.error;
  return '';
}

/** Whether a block has the signed sale: it can't be sent again. Throws when the node can't say. */
export async function isSaleUsed(tx: SellNameTx): Promise<boolean> {
  if (!tx.signature) return false;
  const sent = await findTx(base58Encode(tx.signature));
  return sent?.blockHeight !== undefined;
}

// ------------------------------------------------------------ the seller

/** A 64-byte reference: the account's last one, or random bytes (Core checks only the length since 2022). */
function referenceBytes(reference: string | null): Uint8Array {
  const bytes = reference ? base58Decode(reference) : null;
  if (bytes && bytes.length === REFERENCE_LENGTH) return bytes;
  return crypto.getRandomValues(new Uint8Array(REFERENCE_LENGTH));
}

export type SignResult =
  | { kind: 'signed'; signed: string; created: number }
  | {
      kind: 'failed';
      /** prepare: before Hub was asked; sign: Hub's step. */
      step: 'prepare' | 'sign';
      message: string;
    };

/**
 * The seller signs a sale of the name at the amount, with Hub's
 * SIGN_TRANSACTION, which checks it with Core and doesn't send it. Nothing
 * leaves the app: the caller gives the signed sale to its buyer.
 */
export async function signSellName(args: {
  name: string;
  amount: number;
  seller: { address: string; publicKey: string };
  now?: () => number;
}): Promise<SignResult> {
  const now = args.now ?? Date.now;
  let unsigned: Uint8Array;
  let created: number;
  try {
    const ownerPublicKey = base58Decode(args.seller.publicKey);
    if (!ownerPublicKey || ownerPublicKey.length !== PUBLIC_KEY_LENGTH) {
      return { kind: 'failed', step: 'prepare', message: 'public key' };
    }
    const [fee, account] = await Promise.all([
      unitFeeAtomic('SELL_NAME'),
      accountOf(args.seller.address),
    ]);
    created = now();
    unsigned = encodeSellName({
      timestamp: created,
      txGroupId: 0,
      reference: referenceBytes(account?.reference ?? null),
      ownerPublicKey,
      name: args.name,
      amount: toAtomic(args.amount),
      fee,
    });
  } catch (error) {
    return { kind: 'failed', step: 'prepare', message: messageOf(error) };
  }
  try {
    // Signed only: the buyer's app sends it.
    const answer: unknown = await qortalRequest({
      action: 'SIGN_TRANSACTION',
      unsignedBytes: base58Encode(unsigned),
      process: false,
    });
    const bytes = typeof answer === 'string' ? base58Decode(answer) : null;
    if (!bytes || !isSignedCopy(bytes, unsigned)) {
      return { kind: 'failed', step: 'sign', message: '' };
    }
    return { kind: 'signed', signed: answer as string, created };
  } catch (error) {
    return { kind: 'failed', step: 'sign', message: messageOf(error) };
  }
}

// ------------------------------------------------------------ the buyer

/** Sends a signed transaction (Core's POST /transactions/process, which needs no API key). */
export async function processSigned(
  signed: string
): Promise<{ ok: true } | { ok: false; message: string }> {
  try {
    const res = await fetch('/transactions/process', {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain', 'X-API-VERSION': '2' },
      body: signed,
    });
    if (res.ok) return { ok: true };
    const text = await res.text().catch(() => '');
    // Sent before (another try, or the other app): it is on its way.
    if (text.includes('TRANSACTION_ALREADY_EXISTS')) return { ok: true };
    let message = '';
    try {
      const data = JSON.parse(text) as { message?: unknown };
      message = typeof data?.message === 'string' ? data.message : '';
    } catch {
      message = '';
    }
    return { ok: false, message };
  } catch (error) {
    return { ok: false, message: messageOf(error) };
  }
}

/** Who buys: the account signed in. */
export interface Buyer {
  address: string;
  publicKey: string;
}

export type ListStep = 'checking' | 'listing' | 'waiting';

/** Why the buyer's app stopped short; the name is on sale at the price only when `listed`. */
export type ListFailure =
  | 'node'
  | 'changed_hands'
  | 'other_price'
  | 'hub_cuts'
  | 'expired'
  | 'not_owner'
  | 'primary_locked'
  | 'primary_for_sale'
  | 'short'
  | 'giver_fee'
  | 'refused'
  | 'bought_first'
  | 'slow';

export type ListResult =
  | { kind: 'listed' }
  | { kind: 'failed'; reason: ListFailure; detail?: string }
  | { kind: 'stopped' };

const sleepFor = (ms: number) =>
  new Promise<void>((resolve) => setTimeout(resolve, ms));

/**
 * The buyer's side up to the purchase: check that Hub can buy at the price
 * (utils/hubPrice), that the name is still the seller's and not on sale at
 * another price, that the signed sale is the owner's, in time and wasn't used
 * before, that Core takes it (not for a primary name whose owner has got
 * another name since), that the buyer's primary name isn't for sale (Core
 * refuses their purchase then), and that both can pay (the buyer the price and
 * the purchase's fee, beside what they sent before; the seller the sale's
 * fee), so it isn't put on sale with nobody able to buy it; send the signed
 * sale; wait for it to be in a block. The caller then buys it through Hub, as
 * the Buy button does. A name already on sale at the price needs only the
 * first checks.
 */
export async function listSignedSale(args: {
  name: string;
  /** The seller's address: the name must still be theirs. */
  seller: string;
  /** The signed sale, decoded and as sent. */
  tx: SellNameTx;
  signed: string;
  /** It must be sent before then. */
  until: number;
  buyer: Buyer;
  onStep?: (step: ListStep) => void;
  isAlive?: () => boolean;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
}): Promise<ListResult> {
  const { name, seller, tx } = args;
  const now = args.now ?? Date.now;
  const sleep = args.sleep ?? sleepFor;
  const alive = args.isAlive ?? (() => true);
  const fail = (reason: ListFailure, detail?: string): ListResult => ({
    kind: 'failed',
    reason,
    ...(detail ? { detail } : {}),
  });
  const atPrice = (state: NameState | null) =>
    !!state &&
    state.forSale &&
    state.price !== null &&
    toAtomic(state.price) === tx.amount;

  args.onStep?.('checking');
  if (!hubKeepsPrice(fromAtomic(tx.amount))) return fail('hub_cuts');
  let listed: boolean;
  try {
    // Asked for first: once it was in a block, the name is on sale by it, or
    // was taken off since.
    const used = await isSaleUsed(tx);
    const state = await fetchNameState(name);
    if (!state) return fail('node');
    if (state.owner !== seller) return fail('changed_hands');
    listed = state.forSale;
    if (listed && !atPrice(state)) return fail('other_price');
    if (!listed) {
      if (used || args.until <= now()) return fail('expired');
      const [account, primaryLocked, buyFee, mine, theirs, waiting, primary] =
        await Promise.all([
          accountOf(seller),
          isPrimaryLocked(name, seller),
          unitFeeAtomic('BUY_NAME'),
          balanceOf(args.buyer.address),
          balanceOf(seller),
          waitingTxsOf(args.buyer.publicKey),
          fetchPrimaryName(args.buyer.address),
        ]);
      if (account?.publicKey !== base58Encode(tx.ownerPublicKey))
        return fail('not_owner');
      if (primaryLocked) return fail('primary_locked');
      const primaryState = primary ? await fetchNameState(primary) : null;
      if (primary && !primaryState) return fail('node');
      if (
        primaryState?.forSale ||
        waiting.some(
          (sent) => sent.type === 'SELL_NAME' && sent.name === primary
        )
      )
        return fail('primary_for_sale');
      if (mine - spentBy(waiting) < tx.amount + buyFee) return fail('short');
      if (theirs < tx.fee) return fail('giver_fee');
    }
  } catch {
    return fail('node');
  }
  if (!alive()) return { kind: 'stopped' };
  if (listed) return { kind: 'listed' };

  args.onStep?.('listing');
  const sent = await processSigned(args.signed);
  if (!sent.ok) return fail('refused', sent.message);
  args.onStep?.('waiting');
  const deadline = now() + LISTING_WAIT_MS;
  for (;;) {
    if (!alive()) return { kind: 'stopped' };
    const state = await fetchNameState(name);
    if (state && !state.owner) return fail('changed_hands');
    if (state && state.owner !== seller) return fail('bought_first');
    if (atPrice(state)) return { kind: 'listed' };
    if (now() >= deadline) return fail('slow');
    await sleep(LISTING_POLL_MS);
  }
}
