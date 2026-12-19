import { base58Encode } from '../utils/base58';
import { toAtomic } from '../utils/sellNameTx';
import type { Gift } from './gifts';

/** Name transactions read per page. */
export const HISTORY_PAGE = 50;

export type HistoryFilter = 'all' | 'gifts' | 'sales' | 'names';

export const HISTORY_FILTERS: readonly HistoryFilter[] = [
  'all',
  'gifts',
  'sales',
  'names',
];

/** The transaction types each filter reads; gifts come from QDN instead. */
const TX_TYPES: Record<Exclude<HistoryFilter, 'gifts'>, readonly string[]> = {
  all: [
    'REGISTER_NAME',
    'UPDATE_NAME',
    'SELL_NAME',
    'CANCEL_SELL_NAME',
    'BUY_NAME',
  ],
  sales: ['SELL_NAME', 'CANCEL_SELL_NAME', 'BUY_NAME'],
  names: ['REGISTER_NAME', 'UPDATE_NAME'],
};

export type NameEventKind =
  | 'registered'
  | 'renamed'
  | 'updated'
  | 'listed'
  | 'unlisted'
  | 'sold'
  | 'bought';

/** One of the account's name transactions, as the history shows it. */
export interface NameEvent {
  kind: NameEventKind;
  signature: string;
  timestamp: number;
  name: string;
  /** What a rename changed the name to. */
  newName?: string;
  /** In QORT: the price it was put on sale at, sold or bought for. */
  price?: number;
  /** The buyer of a name sold, the seller of a name bought. */
  party?: string;
}

interface SearchedTx {
  type?: unknown;
  signature?: unknown;
  timestamp?: unknown;
  creatorAddress?: unknown;
  name?: unknown;
  newName?: unknown;
  amount?: unknown;
  seller?: unknown;
}

const text = (value: unknown) => (typeof value === 'string' ? value : '');

/** A transaction Core found for the account, as a history event, or null. */
export function toNameEvent(tx: SearchedTx, address: string): NameEvent | null {
  const signature = text(tx.signature);
  const name = text(tx.name);
  const timestamp = Number(tx.timestamp);
  if (!signature || !name || !Number.isFinite(timestamp)) return null;
  const base = { signature, name, timestamp };
  const price = Number(tx.amount);
  switch (tx.type) {
    case 'REGISTER_NAME':
      return { ...base, kind: 'registered' };
    case 'UPDATE_NAME': {
      const newName = text(tx.newName);
      return newName && newName !== name
        ? { ...base, kind: 'renamed', newName }
        : { ...base, kind: 'updated' };
    }
    case 'SELL_NAME':
      return Number.isFinite(price) ? { ...base, kind: 'listed', price } : null;
    case 'CANCEL_SELL_NAME':
      return { ...base, kind: 'unlisted' };
    case 'BUY_NAME':
      if (!Number.isFinite(price)) return null;
      // Core finds a purchase for its buyer and for its seller.
      if (tx.creatorAddress === address)
        return { ...base, kind: 'bought', price, party: text(tx.seller) };
      if (tx.seller === address)
        return { ...base, kind: 'sold', price, party: text(tx.creatorAddress) };
      return null;
    default:
      return null;
  }
}

/**
 * One page of the account's name transactions in blocks, newest first. The
 * account's own, and the purchases of names it sold.
 */
export async function fetchNameEvents(
  address: string,
  filter: Exclude<HistoryFilter, 'gifts'>,
  page: number
): Promise<{ events: NameEvent[]; more: boolean }> {
  const types = TX_TYPES[filter].map((type) => `txType=${type}`).join('&');
  const res = await fetch(
    `/transactions/search?${types}&address=${encodeURIComponent(address)}&confirmationStatus=CONFIRMED&limit=${HISTORY_PAGE}&offset=${page * HISTORY_PAGE}&reverse=true`
  );
  if (!res.ok) throw new Error(`transactions/search failed: ${res.status}`);
  const rows: unknown = await res.json();
  if (!Array.isArray(rows))
    throw new Error('transactions/search: unexpected response');
  return {
    events: rows
      .map((row) => toNameEvent(row as SearchedTx, address))
      .filter((event): event is NameEvent => event !== null),
    more: rows.length === HISTORY_PAGE,
  };
}

/** Whether the account ever bought or sold a name: one transaction is enough. */
export async function hasNameTrades(address: string): Promise<boolean> {
  const res = await fetch(
    `/transactions/search?txType=BUY_NAME&address=${encodeURIComponent(address)}&confirmationStatus=CONFIRMED&limit=1&reverse=true`
  );
  if (!res.ok) throw new Error(`transactions/search failed: ${res.status}`);
  const rows: unknown = await res.json();
  return Array.isArray(rows) && rows.length > 0;
}

/**
 * Whether the event is a gift's own step, which the history shows as the
 * gift instead: the giver's signed sale, sent by the recipient, and the
 * recipient's purchase at the gift's price.
 */
export function isGiftEvent(
  event: NameEvent,
  gifts: readonly Gift[],
  address: string
): boolean {
  return gifts.some((gift) => {
    const { transferName, transferor, transferee } = gift.pkg;
    if (event.name !== transferName) return false;
    if (event.kind === 'listed') {
      return (
        gift.tx.signature !== undefined &&
        event.signature === base58Encode(gift.tx.signature)
      );
    }
    if (
      event.price === undefined ||
      toAtomic(event.price) !== gift.tx.amount ||
      event.timestamp < gift.tx.timestamp
    )
      return false;
    if (event.kind === 'sold')
      return (
        transferor.address === address && event.party === transferee.address
      );
    if (event.kind === 'bought')
      return (
        transferee.address === address && event.party === transferor.address
      );
    return false;
  });
}
