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
import { within } from '../utils/within';
import {
  fetchNameState,
  limiter,
  primaryNameOf,
  type NameState,
} from './names';
import { findTx, resetPublishCaches } from './publishes';
import {
  accountOf,
  coreText,
  isSaleUsed,
  listSignedSale,
  messageOf,
  signSellName,
  type Buyer,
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
/** The most packages opened that others made for an account, newest first. */
const MAX_OPENED = 100;
/** A package is about a kilobyte; a stranger's can have any size. */
const MAX_PACKAGE_BYTES = 1_000_000;
/** One of theirs that can't be opened is tried again after a minute, then two, four, up to this. */
const MAX_RETRY_MINUTES = 30;
/** How far apart the clocks of two computers may be. */
export const CLOCK_MARGIN_MS = 60 * 60_000;
/** How long a package the node is still getting may hold up the others. */
const OPEN_WAIT_MS = 10_000;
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
  /** Of the transaction that published it (api/publishes.ts). */
  signature?: string;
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

/** Tells gifts apart: nobody else can publish at the same place. */
export const giftId = ({ row }: Pick<Gift, 'row'>): string =>
  `${row.name}\u0000${row.identifier}`;

/**
 * Where a gift stands, from the name as Core has it now:
 * - open: the giver still holds it, off sale, in time for the recipient;
 * - listed: on sale at the gift's price, for the recipient to buy;
 * - expired: the giver still holds it, and its sale can't be sent any more:
 *   the 24 hours ran out, or it was on sale by it and taken off again;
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

/** Whether a package's identifier names the address, as its giver or for it. */
export const isNamed = (row: GiftRow, address: string): boolean =>
  row.identifier.toLowerCase().includes(`-${abbreviateAddress(address)}-`);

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
  // Its 24 hours begin at its time, and Core takes no sale from the future.
  if (tx.timestamp > (row.updated ?? row.created) + CLOCK_MARGIN_MS)
    return null;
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
  now: number,
  /** A block had its sale before the name was read. */
  used = false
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
  return now < gift.until && !used ? 'open' : 'expired';
}

/** Where the gift stands by what the node says now. */
export async function fetchGiftStatus(
  gift: Gift,
  now: number
): Promise<GiftStatus> {
  const read = () => fetchNameState(gift.pkg.transferName);
  const status = giftStatus(gift, await read(), now);
  if (status !== 'open' || !(await isSaleUsed(gift.tx).catch(() => false)))
    return status;
  // On sale by it since the name was read, or taken off again.
  return giftStatus(gift, await read(), now, true);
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

// ------------------------------------------------------------ reading

const rowKey = (row: GiftRow) =>
  `${row.name}\u0000${row.identifier}\u0000${row.updated ?? row.created}`;

/**
 * The rows of the packages that name the address, newest first, without
 * withdrawn ones. Only those are asked for, so that no number of packages
 * for other accounts can push them out of the answer.
 */
export async function searchGiftRows(address: string): Promise<GiftRow[]> {
  const rows: GiftRow[] = [];
  const seen = new Set<string>();
  for (let page = 0; page < SEARCH_MAX_PAGES; page++) {
    const text = await coreText(
      `/arbitrary/resources/search?mode=ALL&service=${GIFT_SERVICE}&identifier=-${abbreviateAddress(address)}-&includemetadata=false&reverse=true&limit=${SEARCH_PAGE}&offset=${page * SEARCH_PAGE}`
    );
    const batch: unknown = JSON.parse(text);
    if (!Array.isArray(batch))
      throw new Error('resources/search: unexpected answer');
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
      if (Number(item.size) > MAX_PACKAGE_BYTES) continue;
      rows.push({
        name: item.name,
        identifier: item.identifier,
        ...(typeof item.latestSignature === 'string' && {
          signature: item.latestSignature,
        }),
        size: Number(item.size) || 0,
        created: Number(item.created) || 0,
        ...(Number(item.updated) > 0 && { updated: Number(item.updated) }),
      });
    }
    if (batch.length < SEARCH_PAGE) break;
  }
  return rows;
}

/**
 * Fetches and decrypts a package (only its two parties can). Null when it
 * holds no gift; throws when it can't be opened now, such as while the node
 * is still getting the file.
 */
async function openGift(row: GiftRow): Promise<Gift | null> {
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
  if (!encrypted) throw new Error('The package came empty');
  if (encrypted.trim() === TOMBSTONE_BASE64) return null;
  const decrypted: unknown = await qortalRequest({
    action: 'DECRYPT_DATA',
    encryptedData: encrypted,
  });
  if (typeof decrypted !== 'string' || !decrypted) return null;
  if (decrypted.trim() === TOMBSTONE_BASE64) return null;
  try {
    return giftFromPackage(row, base64ToJson(decrypted));
  } catch {
    return null;
  }
}

/** The gift in a package, or null when it holds none. */
type Opened = Gift | null | 'unopened';

/** Opened packages by row, for the session: a package doesn't change without a new row. */
const openedGifts = new Map<string, Promise<Opened>>();
/**
 * So few at a time: one whose file no node has takes up to a minute, and what
 * else the app asks for waits behind it. The account's own have a turn of
 * their own, so that no stranger's package holds them up.
 */
const ownQueue = limiter(3);
const othersQueue = limiter(2);
/** Others' packages that couldn't be opened, and when to try again. */
const failures = new Map<string, { times: number; again: number }>();

/** What is in a package, or 'unopened' when that can't be told now. */
function readGift(row: GiftRow, own: boolean): Promise<Opened> {
  const key = rowKey(row);
  let pending = openedGifts.get(key);
  if (pending) return pending;
  const failed = own ? undefined : failures.get(key);
  if (failed && Date.now() < failed.again) return Promise.resolve('unopened');
  pending = (own ? ownQueue : othersQueue)(() => openGift(row)).catch(() => {
    openedGifts.delete(key);
    const times = (failed?.times ?? 0) + 1;
    const minutes = Math.min(2 ** (times - 1), MAX_RETRY_MINUTES);
    failures.set(key, { times, again: Date.now() + minutes * 60_000 });
    return 'unopened' as const;
  });
  openedGifts.set(key, pending);
  return pending;
}

export function resetGiftCaches(): void {
  resetPublishCaches();
  openedGifts.clear();
  failures.clear();
  sentGifts.length = 0;
}

/**
 * The account that published the package, whoever has the name it is under
 * now. Throws when the node can't say.
 */
async function publisherOf(row: GiftRow): Promise<string> {
  const tx = row.signature ? await findTx(row.signature) : null;
  if (tx) return tx.creatorAddress;
  // A node that was just updated may still be filling in the signatures.
  const state = await fetchNameState(row.name);
  if (!state) throw new Error(`Couldn't check who has ${row.name}`);
  return state.owner;
}

/**
 * The account's gifts, newest first: those made for it and those it made.
 * Only packages whose identifier names its address are opened, and a gift
 * counts only when its giver published it, so nobody else can put an offer
 * in the giver's list, or keep one from it. `unopened` are packages of its
 * own that can't be read now.
 */
export async function loadGifts(address: string): Promise<{
  incoming: Gift[];
  outgoing: Gift[];
  unopened: GiftRow[];
}> {
  const found = (await searchGiftRows(address)).filter((row) =>
    isNamed(row, address)
  );
  const publishers = new Map(
    await Promise.all(
      found.map(async (row) => [row, await publisherOf(row)] as const)
    )
  );
  let others = 0;
  const rows = found.filter(
    (row) => publishers.get(row) === address || ++others <= MAX_OPENED
  );
  const opened = await Promise.all(
    rows.map((row) =>
      within(
        readGift(row, publishers.get(row) === address),
        OPEN_WAIT_MS,
        'unopened' as const
      )
    )
  );
  const valid = opened.filter(
    (gift, i): gift is Gift =>
      gift !== null &&
      gift !== 'unopened' &&
      publishers.get(rows[i]) === gift.pkg.transferor.address
  );
  const listed = new Set(valid.map(giftId));
  for (const gift of sentGifts)
    if (gift.pkg.transferor.address === address && !listed.has(giftId(gift)))
      valid.unshift(gift);
  return {
    incoming: valid.filter((gift) => gift.pkg.transferee.address === address),
    outgoing: valid.filter((gift) => gift.pkg.transferor.address === address),
    unopened: rows.filter(
      (row, i) => opened[i] === 'unopened' && publishers.get(row) === address
    ),
  };
}

/**
 * The giver's offer of the name that can still be accepted, if there is one.
 * Throws when that can't be told.
 */
export async function fetchOpenOffer(
  name: string,
  giver: string
): Promise<Gift | null> {
  const { outgoing, unopened } = await loadGifts(giver);
  const now = Date.now();
  // Q-Assets may send its sale until the day is over.
  const inTime = (signed: number) => now < signed + TX_EXPIRY_MS;
  for (const gift of outgoing)
    if (
      gift.pkg.transferName === name &&
      inTime(gift.tx.timestamp) &&
      !(await isSaleUsed(gift.tx))
    )
      return gift;
  if (unopened.some((row) => inTime(row.created)))
    throw new Error("a gift that may still be open can't be read");
  return null;
}

// ------------------------------------------------------------ the recipient

/**
 * The recipient's side up to the purchase (api/signedSale.ts): every check,
 * then the giver's signed sale goes out and gets into a block. The caller
 * then buys the name through Hub, as the Buy button does.
 */
export function listGift(args: {
  gift: Gift;
  buyer: Buyer;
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
