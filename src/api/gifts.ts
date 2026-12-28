/**
 * Giving a name to another account, in Q-Assets' format so either app can
 * finish it (Q-Assets: src/utils/nbaTransfers.ts, its "NBA transfers").
 *
 * Core has no gift: a name changes hands by SELL_NAME and BUY_NAME, and
 * SELL_NAME names no buyer. So the giver signs a SELL_NAME at a price they
 * choose without sending it (Hub's SIGN_TRANSACTION) and publishes it
 * encrypted to the recipient and themselves:
 * - DOCUMENT_PRIVATE `nba-transfer-<from>-<to>-<yyyymmdd>-<random>` under the
 *   giver's primary name, <from> and <to> each address's first 3 and last 4
 *   characters in lower case;
 * - JSON `{version: 1, type: "qassets-nba-transfer", createdAt,
 *   packageIdentifier, transferName, amount, note, transferor, transferee,
 *   sellerSignedTransaction, reencryptedResources}`, the signed sale in base58.
 * The recipient's app sends the signed sale, waits for its block (Core takes
 * a BUY_NAME only once the sale is in one), then buys the name at that price.
 * For that block or so anyone else could buy it first, paying the giver. Once
 * the recipient's purchase is in, the giver can send the price back.
 *
 * Core takes a signed transaction into a block within 24 hours of its time or
 * never, so an offer runs out a day after it is signed, and it can't be taken
 * back before then. Q-Assets marks a package it withdrew by republishing it
 * as the one byte "d".
 */
import { roundQort } from '../utils/auctionRules';
import { base58Decode, base58Encode } from '../utils/base58';
import { base64ToJson, jsonToBase64 } from '../utils/json64';
import {
  decodeSellName,
  toAtomic,
  TX_EXPIRY_MS,
  type SellNameTx,
} from '../utils/sellNameTx';
import { fetchNameState, primaryNameOf, type NameState } from './names';
import {
  accountOf,
  coreText,
  listSignedSale,
  messageOf,
  signSellName,
  type ListResult,
  type ListStep,
} from './signedSale';

export type { ListFailure, ListResult, ListStep } from './signedSale';

export const GIFT_PREFIX = 'nba-transfer-';
export const GIFT_SERVICE = 'DOCUMENT_PRIVATE';
export const GIFT_TYPE = 'qassets-nba-transfer';
/** Q-Assets' tags; Core drops any over 20 characters. */
export const GIFT_TAGS = [
  'qassets-nba',
  'qassets-nba-transfer',
  'encryption - direct',
];
export const GIFT_DESCRIPTION =
  'Signed name-transfer package prepared by Names for the intended transferee.';
/** "d", Q-Assets' withdrawn package. */
const TOMBSTONE_BASE64 = 'ZA==';
const TOMBSTONE_SIZE = 1;
/** The recipient starts by this long before Core's 24 hours run out, so the sale is in a block in time. */
export const GIFT_MARGIN_MS = 10 * 60_000;
const SEARCH_PAGE = 100;
const SEARCH_MAX_PAGES = 5;
/** The most packages opened per load, newest first. */
const MAX_OPENED = 20;
const ADDRESS = /^Q[1-9A-HJ-NP-Za-km-z]{33}$/;

export interface GiftParty {
  address: string;
  name?: string | null;
  publicKey?: string | null;
}

export interface GiftPackage {
  version: 1;
  type: typeof GIFT_TYPE;
  createdAt: number;
  packageIdentifier: string;
  /** The name given. */
  transferName: string;
  /** The sale's price, in QORT. */
  amount: number;
  note?: string | null;
  transferor: GiftParty;
  transferee: GiftParty;
  /** The giver's signed SELL_NAME, base58. */
  sellerSignedTransaction: string;
  reencryptedResources?: unknown[];
}

/** A package's search row. */
export interface GiftRow {
  /** The name it is published under. */
  name: string;
  identifier: string;
  size: number;
  created: number;
  updated?: number;
}

export interface Gift {
  row: GiftRow;
  pkg: GiftPackage;
  /** The signed sale, read from the package. */
  tx: SellNameTx;
  /** The recipient starts before then (ms). */
  until: number;
}

/**
 * Where a gift stands, from the name as Core has it now:
 * - open: the giver still holds it, off sale, in time for the recipient;
 * - listed: on sale at the gift's price, for the recipient to buy;
 * - expired: the giver still holds it and the 24 hours ran out;
 * - given: the recipient holds it;
 * - taken: someone else holds it;
 * - gone: nobody holds it: it was renamed;
 * - elsewhere: the giver has it on sale at another price;
 * - unknown: Core couldn't say.
 */
export type GiftStatus =
  | 'open'
  | 'listed'
  | 'expired'
  | 'given'
  | 'taken'
  | 'gone'
  | 'elsewhere'
  | 'unknown';

// ------------------------------------------------------------ format

/** An address's part of a package identifier: its first 3 and last 4 characters, in lower case. */
export function abbreviateAddress(address: string): string {
  const trimmed = (address || '').trim();
  if (!trimmed) return 'unk0000';
  return `${trimmed.slice(0, 3)}${trimmed.slice(-4)}`.toLowerCase();
}

function randomSegment(length = 6): string {
  const alphabet = 'abcdefghijklmnopqrstuvwxyz0123456789';
  const bytes = crypto.getRandomValues(new Uint8Array(length));
  let out = '';
  for (const byte of bytes) out += alphabet[byte % alphabet.length];
  return out;
}

export function giftIdentifier(
  from: string,
  to: string,
  date = new Date(),
  random = randomSegment()
): string {
  const day = `${date.getFullYear()}${String(date.getMonth() + 1).padStart(2, '0')}${String(date.getDate()).padStart(2, '0')}`;
  return `${GIFT_PREFIX}${abbreviateAddress(from)}-${abbreviateAddress(to)}-${day}-${random}`.slice(
    0,
    120
  );
}

/**
 * The package as a gift, or null when it isn't a whole one: its sale signed,
 * a SELL_NAME of its name at its amount, from its giver's key when it names
 * one.
 */
export function giftFromPackage(row: GiftRow, value: unknown): Gift | null {
  const pkg = value as Partial<GiftPackage> | null;
  if (!pkg || pkg.version !== 1 || pkg.type !== GIFT_TYPE) return null;
  if (typeof pkg.transferName !== 'string') return null;
  if (
    typeof pkg.amount !== 'number' ||
    !Number.isFinite(pkg.amount) ||
    pkg.amount <= 0
  )
    return null;
  if (
    typeof pkg.transferor?.address !== 'string' ||
    typeof pkg.transferee?.address !== 'string' ||
    typeof pkg.sellerSignedTransaction !== 'string'
  )
    return null;
  const bytes = base58Decode(pkg.sellerSignedTransaction);
  const tx = bytes ? decodeSellName(bytes) : null;
  if (!tx?.signature || tx.name !== pkg.transferName) return null;
  if (tx.amount !== toAtomic(pkg.amount)) return null;
  if (
    pkg.transferor.publicKey &&
    pkg.transferor.publicKey !== base58Encode(tx.ownerPublicKey)
  )
    return null;
  return {
    row,
    pkg: pkg as GiftPackage,
    tx,
    until: tx.timestamp + TX_EXPIRY_MS - GIFT_MARGIN_MS,
  };
}

export function giftStatus(
  gift: Gift,
  state: NameState | null,
  now: number
): GiftStatus {
  if (!state) return 'unknown';
  if (!state.owner) return 'gone';
  if (state.owner === gift.pkg.transferee.address) return 'given';
  if (state.owner !== gift.pkg.transferor.address) return 'taken';
  if (state.forSale) {
    return state.price !== null && toAtomic(state.price) === gift.tx.amount
      ? 'listed'
      : 'elsewhere';
  }
  return now < gift.until ? 'open' : 'expired';
}

export interface Recipient {
  address: string;
  /** Their primary name, or the name typed. */
  name: string | null;
  /** Null until the account has made a transaction. */
  publicKey: string | null;
}

export type RecipientLookup =
  | { kind: 'found'; recipient: Recipient }
  | { kind: 'unknown' }
  | { kind: 'error' };

/** Whose name or address it is, with their public key. */
export async function lookupRecipient(input: string): Promise<RecipientLookup> {
  const text = input.trim();
  if (!text) return { kind: 'unknown' };
  try {
    let address: string;
    let typedName: string | null = null;
    if (ADDRESS.test(text)) {
      address = text;
    } else {
      const state = await fetchNameState(text);
      if (!state) return { kind: 'error' };
      if (!state.owner) return { kind: 'unknown' };
      address = state.owner;
      typedName = state.name;
    }
    const [account, primary] = await Promise.all([
      accountOf(address),
      primaryNameOf(address),
    ]);
    if (!account && !typedName) return { kind: 'unknown' };
    return {
      kind: 'found',
      recipient: {
        address,
        name: primary ?? typedName,
        publicKey: account?.publicKey ?? null,
      },
    };
  } catch {
    return { kind: 'error' };
  }
}

// ------------------------------------------------------------ the giver

export type GiveResult =
  | { kind: 'sent'; gift: Gift }
  | {
      kind: 'failed';
      /** prepare: before Hub was asked; sign or publish: Hub's step. */
      step: 'prepare' | 'sign' | 'publish';
      message: string;
    };

/**
 * The giver signs a sale of the name at the amount (Hub's SIGN_TRANSACTION,
 * which checks it with Core and doesn't send it) and publishes it, encrypted
 * for the recipient and themselves, under their primary name. Nothing is
 * sent anywhere until the publish: a refusal at either step leaves no trace.
 */
export async function giveName(args: {
  name: string;
  amount: number;
  giver: { address: string; publicKey: string; primaryName: string };
  recipient: Recipient & { publicKey: string };
  now?: () => number;
}): Promise<GiveResult> {
  const { name, giver, recipient } = args;
  const signing = await signSellName({
    name,
    amount: args.amount,
    seller: { address: giver.address, publicKey: giver.publicKey },
    now: args.now,
  });
  if (signing.kind === 'failed') return signing;
  const { signed, created } = signing;

  const identifier = giftIdentifier(
    giver.address,
    recipient.address,
    new Date(created)
  );
  const pkg: GiftPackage = {
    version: 1,
    type: GIFT_TYPE,
    createdAt: created,
    packageIdentifier: identifier,
    transferName: name,
    amount: roundQort(args.amount),
    note: null,
    transferor: {
      address: giver.address,
      name: giver.primaryName,
      publicKey: giver.publicKey,
    },
    transferee: {
      address: recipient.address,
      name: recipient.name,
      publicKey: recipient.publicKey,
    },
    sellerSignedTransaction: signed,
    reencryptedResources: [],
  };
  // Read back as the recipient's app will, before anything leaves.
  const gift = giftFromPackage(
    { name: giver.primaryName, identifier, size: 0, created },
    pkg
  );
  if (!gift) return { kind: 'failed', step: 'sign', message: '' };
  try {
    // Hub encrypts data64 as it does a file (qapp-core's types list only the
    // file), for these keys and the account's own.
    await qortalRequest({
      action: 'PUBLISH_QDN_RESOURCE',
      name: giver.primaryName,
      service: GIFT_SERVICE,
      identifier,
      data64: jsonToBase64(pkg),
      title: `NBA transfer package for ${name}`,
      description: GIFT_DESCRIPTION,
      tags: GIFT_TAGS,
      encrypt: true,
      publicKeys: [recipient.publicKey, giver.publicKey],
    } as unknown as Parameters<typeof qortalRequest>[0]);
  } catch (error) {
    return { kind: 'failed', step: 'publish', message: messageOf(error) };
  }
  sentGifts.push(gift);
  return { kind: 'sent', gift };
}

/** Gifts made in this session, shown until the search has them. */
const sentGifts: Gift[] = [];

/**
 * Gifts whose price this session sent back. The payment can take a moment to
 * show in a search, and until then the gift must not offer to pay again.
 */
const paidBack = new Set<string>();

export function notePaidBack(gift: Gift): void {
  paidBack.add(gift.pkg.packageIdentifier);
}

export function isPaidBack(gift: Gift): boolean {
  return paidBack.has(gift.pkg.packageIdentifier);
}

// ------------------------------------------------------------ reading

const rowKey = (row: GiftRow) =>
  `${row.name}\u0000${row.identifier}\u0000${row.updated ?? row.created}`;

/** Every package's row, newest first, without withdrawn ones. */
export async function searchGiftRows(): Promise<GiftRow[]> {
  const rows: GiftRow[] = [];
  const seen = new Set<string>();
  for (let page = 0; page < SEARCH_MAX_PAGES; page++) {
    const text = await coreText(
      `/arbitrary/resources/searchsimple?service=${GIFT_SERVICE}&identifier=${GIFT_PREFIX}&prefix=true&limit=${SEARCH_PAGE}&offset=${page * SEARCH_PAGE}&reverse=true`
    );
    const data: unknown = JSON.parse(text);
    const batch = Array.isArray(data) ? data : [];
    for (const item of batch) {
      if (
        typeof item?.name !== 'string' ||
        typeof item?.identifier !== 'string'
      )
        continue;
      if (!item.identifier.startsWith(GIFT_PREFIX)) continue;
      const key = `${item.name}\u0000${item.identifier}`;
      if (seen.has(key)) continue;
      seen.add(key);
      if (Number(item.size) === TOMBSTONE_SIZE) continue;
      rows.push({
        name: item.name,
        identifier: item.identifier,
        size: Number(item.size) || 0,
        created: Number(item.created) || 0,
        ...(Number(item.updated) > 0 && { updated: Number(item.updated) }),
      });
    }
    if (batch.length < SEARCH_PAGE) break;
  }
  return rows;
}

/** Fetches and decrypts a package (only its two parties can). */
async function openGift(row: GiftRow): Promise<Gift | null> {
  try {
    const answer: unknown = await qortalRequest({
      action: 'FETCH_QDN_RESOURCE',
      name: row.name,
      service: GIFT_SERVICE,
      identifier: row.identifier,
      encoding: 'base64',
    });
    const record = answer as { data64?: unknown; base64?: unknown } | null;
    const encrypted =
      typeof answer === 'string'
        ? answer
        : typeof record?.data64 === 'string'
          ? record.data64
          : typeof record?.base64 === 'string'
            ? record.base64
            : '';
    if (!encrypted || encrypted.trim() === TOMBSTONE_BASE64) return null;
    const decrypted: unknown = await qortalRequest({
      action: 'DECRYPT_DATA',
      encryptedData: encrypted,
    });
    if (typeof decrypted !== 'string' || !decrypted) return null;
    if (decrypted.trim() === TOMBSTONE_BASE64) return null;
    return giftFromPackage(row, base64ToJson(decrypted));
  } catch {
    return null;
  }
}

/** Opened packages by row, for the session: a package doesn't change without a new row. */
const openedGifts = new Map<string, Promise<Gift | null>>();

export function readGift(row: GiftRow): Promise<Gift | null> {
  const key = rowKey(row);
  let pending = openedGifts.get(key);
  if (!pending) {
    pending = openGift(row);
    openedGifts.set(key, pending);
  }
  return pending;
}

export function resetGiftCaches(): void {
  openedGifts.clear();
  sentGifts.length = 0;
  paidBack.clear();
}

/**
 * The account's gifts, newest first: those made for it and those it made.
 * Only packages whose identifier names its address are opened, and a gift
 * counts only when the name it is published under belongs to its giver, so
 * nobody else can put an offer in the giver's list.
 */
export async function loadGifts(
  address: string
): Promise<{ incoming: Gift[]; outgoing: Gift[] }> {
  const key = `-${abbreviateAddress(address)}-`;
  const rows = (await searchGiftRows())
    .filter((row) => row.identifier.toLowerCase().includes(key))
    .slice(0, MAX_OPENED);
  const opened = await Promise.all(rows.map((row) => readGift(row)));
  const gifts: Gift[] = [];
  const seen = new Set<string>();
  for (const gift of opened) {
    if (!gift || seen.has(gift.pkg.packageIdentifier)) continue;
    seen.add(gift.pkg.packageIdentifier);
    gifts.push(gift);
  }
  const publishers = new Map<string, Promise<string | null>>();
  const publisherOf = (name: string) => {
    let pending = publishers.get(name);
    if (!pending) {
      pending = fetchNameState(name).then((state) => state?.owner ?? null);
      publishers.set(name, pending);
    }
    return pending;
  };
  const checked = await Promise.all(
    gifts.map(async (gift) =>
      (await publisherOf(gift.row.name)) === gift.pkg.transferor.address
        ? gift
        : null
    )
  );
  const valid = checked.filter((gift): gift is Gift => gift !== null);
  for (const gift of sentGifts) {
    if (gift.pkg.transferor.address !== address) continue;
    if (seen.has(gift.pkg.packageIdentifier)) continue;
    valid.unshift(gift);
  }
  return {
    incoming: valid.filter((gift) => gift.pkg.transferee.address === address),
    outgoing: valid.filter((gift) => gift.pkg.transferor.address === address),
  };
}

export interface ChainTx {
  signature: string;
  timestamp: number;
  confirmed: boolean;
}

interface SearchedTx {
  signature?: unknown;
  timestamp?: unknown;
  blockHeight?: unknown;
  creatorAddress?: unknown;
  recipient?: unknown;
  seller?: unknown;
  name?: unknown;
  amount?: unknown;
}

async function searchTransactions(
  txType: string,
  address: string,
  confirmationStatus: 'CONFIRMED' | 'BOTH'
): Promise<SearchedTx[]> {
  const data: unknown = JSON.parse(
    await coreText(
      `/transactions/search?txType=${txType}&address=${encodeURIComponent(address)}&confirmationStatus=${confirmationStatus}&limit=50&reverse=true`
    )
  );
  return Array.isArray(data) ? (data as SearchedTx[]) : [];
}

const sameAmount = (amount: unknown, atomic: bigint) => {
  const value = Number(amount);
  return Number.isFinite(value) && value >= 0 && toAtomic(value) === atomic;
};

const chainTx = (tx: SearchedTx): ChainTx => ({
  signature: String(tx.signature ?? ''),
  timestamp: Number(tx.timestamp) || 0,
  confirmed: Number(tx.blockHeight) > 0,
});

/** The recipient's purchase of the name from the giver at the gift's price, once it is in a block. */
export async function findGiftPurchase(gift: Gift): Promise<ChainTx | null> {
  const { transferor, transferee, transferName } = gift.pkg;
  const rows = await searchTransactions(
    'BUY_NAME',
    transferee.address,
    'CONFIRMED'
  );
  const match = rows.find(
    (tx) =>
      tx.name === transferName &&
      tx.creatorAddress === transferee.address &&
      tx.seller === transferor.address &&
      sameAmount(tx.amount, gift.tx.amount) &&
      Number(tx.timestamp) >= gift.tx.timestamp
  );
  return match ? chainTx(match) : null;
}

/** A payment of the gift's price from the giver to the recipient since `since`, sent or in a block. */
export async function findPayback(
  gift: Gift,
  since: number
): Promise<ChainTx | null> {
  const { transferor, transferee } = gift.pkg;
  const rows = await searchTransactions('PAYMENT', transferor.address, 'BOTH');
  const match = rows.find(
    (tx) =>
      tx.creatorAddress === transferor.address &&
      tx.recipient === transferee.address &&
      sameAmount(tx.amount, gift.tx.amount) &&
      Number(tx.timestamp) >= since
  );
  return match ? chainTx(match) : null;
}

// ------------------------------------------------------------ the recipient

/**
 * The recipient's side up to the purchase: check that the name is still the
 * giver's and not on sale at another price, that the signed sale is the
 * owner's and in time, and that both can pay (the recipient the price and
 * the purchase's fee, the giver the sale's fee), so it isn't put on sale with
 * nobody able to buy it; send the giver's signed sale; wait for it to be in
 * a block. The caller then buys it through Hub, as the Buy button does.
 */
export function listGift(args: {
  gift: Gift;
  buyerAddress: string;
  onStep?: (step: ListStep) => void;
  isAlive?: () => boolean;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
}): Promise<ListResult> {
  const { gift, ...rest } = args;
  return listSignedSale({
    ...rest,
    name: gift.pkg.transferName,
    seller: gift.pkg.transferor.address,
    tx: gift.tx,
    signed: gift.pkg.sellerSignedTransaction,
    until: gift.until,
  });
}
