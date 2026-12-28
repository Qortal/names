/**
 * Name auctions in Q-Shop's format, so an auction started in either app
 * takes bids in both.
 *
 * - The listing is a DOCUMENT `q-store-nameauction` under the name itself
 *   (only its owner can publish there): JSON `{v: 1, name, owner, uid,
 *   terms, created}` in `auction.json`, titled "Name auction", with the
 *   terms in its description (`nameauc:<uid>;s:<start>;e:<end>;
 *   b:<startingBid>;r:<reserve>?;n:<buyNow>?;x:<extendMinutes>;o:<owner
 *   address>`), so one search lists every auction. It counts only when that
 *   owner published it, and while they still own the name.
 * - An auction with no bids is ended by publishing over the listing: the
 *   JSON `{deleted: true}`, titled, described and tagged "deleted".
 * - A bid is a DOCUMENT `q-store-namebid-<uid>-<bid uid>` under the
 *   bidder's name: JSON `{v: 1, name, auction, amount, coin: "QORT",
 *   created}` in `bid.json`, titled "Bid", described `bid:<amount>;to:<name,
 *   URI-encoded>`. Who bid and when are Core's (the publishing name and
 *   `created`); a bid republished later is marked edited and doesn't count
 *   (src/utils/auctionRules.ts).
 * - When it ends, the seller hands the name over (src/api/auctionSale.ts).
 *
 * What this session publishes shows here at once, before a search lists it.
 */
import {
  amountString,
  auctionState,
  MAX_BID,
  roundQort,
  type AuctionState,
  type AuctionTerms,
  type Bid,
} from '../utils/auctionRules';
import { hubMessage, isHubDecline } from '../utils/hubErrors';
import { jsonToBase64 } from '../utils/json64';
import { bidsOnChain, isLateBid, isSameBid } from './auctionConfirm';
import {
  fetchMetadata,
  fetchPublishTx,
  type PublishMetadata,
} from './publishes';

export const NAME_AUCTION_ID = 'q-store-nameauction';
export const NAME_AUCTION_TITLE = 'Name auction';
export const NAME_BID_BASE = 'q-store-namebid';
export const BID_TITLE = 'Bid';
export const AUCTION_PAGE = 100;
export const BIDS_TTL_MS = 60_000;

/** A row of Core's /arbitrary/resources/search with metadata. */
export interface QdnRow {
  name: string;
  identifier?: string;
  service?: string;
  created?: number;
  updated?: number;
  /** The transaction that published it (last). */
  latestSignature?: string;
  metadata?: PublishMetadata;
}

export interface NameAuction {
  /** The name for auction (the listing's publisher). */
  name: string;
  uid: string;
  /** The seller's address when it was listed. */
  owner: string;
  terms: AuctionTerms;
  /** Core's time for the listing. */
  created: number;
}

/** A bid with where it comes from. */
export interface NameBid extends Bid {
  /** Its transaction. */
  signature?: string;
  /** Placed here, and in no search yet. */
  unlisted?: true;
}

/** A bid whose amount the node hasn't got yet. */
export type UnreadBid = Pick<NameBid, 'bidder' | 'created' | 'signature'>;

const UID = /^[A-Za-z0-9]{6,16}$/;
const ADDRESS = /^Q[1-9A-HJ-NP-Za-km-z]{20,40}$/;
const DELETED = 'deleted';

/** A listing Q-Shop ended by publishing over it. */
export function isDeletedRow(row: Pick<QdnRow, 'metadata'>): boolean {
  const meta = row.metadata;
  if (meta?.title !== DELETED) return false;
  return (
    (Array.isArray(meta.tags) && meta.tags.includes(DELETED)) ||
    meta.description === DELETED
  );
}

/** A listing's terms from its search row, or null when it isn't one. */
export function auctionFromRow(row: QdnRow): NameAuction | null {
  if (!row?.name || row.identifier !== NAME_AUCTION_ID || isDeletedRow(row))
    return null;
  const parts = new Map<string, string>();
  for (const part of String(row.metadata?.description ?? '').split(';')) {
    const at = part.indexOf(':');
    if (at > 0) parts.set(part.slice(0, at), part.slice(at + 1));
  }
  const uid = parts.get('nameauc') ?? '';
  const owner = parts.get('o') ?? '';
  const num = (key: string) =>
    parts.has(key) ? Number(parts.get(key)) : undefined;
  const start = num('s');
  const end = num('e');
  const startingBid = num('b');
  const extendMinutes = num('x') ?? 0;
  const reserve = num('r');
  const buyNow = num('n');
  if (!UID.test(uid) || !ADDRESS.test(owner)) return null;
  if (
    start === undefined ||
    end === undefined ||
    !Number.isFinite(start) ||
    !Number.isFinite(end) ||
    !(end > start)
  )
    return null;
  if (
    !(startingBid !== undefined && startingBid > 0) ||
    !Number.isInteger(extendMinutes) ||
    extendMinutes < 0 ||
    extendMinutes > 60
  )
    return null;
  if (reserve !== undefined && !(reserve > 0)) return null;
  if (buyNow !== undefined && !(buyNow >= startingBid)) return null;
  const created = Number(row.created);
  return {
    name: row.name,
    uid,
    owner,
    created: Number.isFinite(created) ? created : 0,
    terms: {
      v: 1,
      start,
      end,
      startingBid: roundQort(startingBid),
      ...(reserve !== undefined && { reserve: roundQort(reserve) }),
      ...(buyNow !== undefined && { buyNow: roundQort(buyNow) }),
      extendMinutes,
    },
  };
}

export function nameBidPrefix(uid: string): string {
  return `${NAME_BID_BASE}-${uid}-`;
}

const AMOUNT = /^bid:(\d{1,9}(?:\.\d{1,8})?);to:(\S{1,200})$/;

function decoded(text: string): string | null {
  try {
    return decodeURIComponent(text);
  } catch {
    return null;
  }
}

/** The bids among search rows: this exact prefix, naming `to`, with an amount. */
export function bidsFromRows(
  rows: readonly QdnRow[],
  prefix: string,
  to: string
): NameBid[] {
  const bids: NameBid[] = [];
  for (const row of rows) {
    if (
      !row?.name ||
      typeof row.identifier !== 'string' ||
      !row.identifier.startsWith(prefix)
    )
      continue;
    const uid = row.identifier.slice(prefix.length);
    if (!/^[A-Za-z0-9]{1,16}$/.test(uid)) continue;
    const match = AMOUNT.exec(row.metadata?.description?.trim() ?? '');
    const created = Number(row.created);
    if (
      !match ||
      decoded(match[2]) !== to ||
      !Number.isFinite(created) ||
      created <= 0
    )
      continue;
    const updated = Number(row.updated);
    bids.push({
      id: row.identifier,
      bidder: row.name,
      amount: Number(match[1]),
      created,
      ...(row.latestSignature && { signature: row.latestSignature }),
      ...(Number.isFinite(updated) && updated > created && { edited: true }),
    });
  }
  return bids;
}

/** Every DOCUMENT whose identifier starts with `identifier`, a page at a time. */
async function searchDocuments(
  identifier: string,
  reverse: boolean,
  maxPages: number
): Promise<{ rows: QdnRow[]; complete: boolean }> {
  const rows: QdnRow[] = [];
  for (let page = 0; page < maxPages; page++) {
    const params = new URLSearchParams({
      mode: 'ALL',
      service: 'DOCUMENT',
      identifier,
      prefix: 'true',
      includemetadata: 'true',
      reverse: String(reverse),
      limit: String(AUCTION_PAGE),
      offset: String(page * AUCTION_PAGE),
    });
    const res = await fetch(`/arbitrary/resources/search?${params}`);
    if (!res.ok) throw new Error(`resources/search failed: ${res.status}`);
    const batch: unknown = await res.json();
    if (!Array.isArray(batch))
      throw new Error('resources/search: unexpected response');
    rows.push(...(batch as QdnRow[]));
    if (batch.length < AUCTION_PAGE) return { rows, complete: true };
  }
  return { rows, complete: false };
}

/**
 * Whether its seller published it. An earlier owner of the name can have
 * left one behind in the name of the one they sold it to.
 */
async function isBySeller(row: QdnRow, auction: NameAuction): Promise<boolean> {
  if (!row.latestSignature) return true;
  try {
    const { creatorAddress } = await fetchPublishTx(row.latestSignature);
    return creatorAddress === auction.owner;
  } catch {
    // The node can't say.
    return true;
  }
}

/**
 * Every name auction listed (at most 500 listings) that ends after `since`,
 * each name once.
 */
export async function fetchNameAuctions(since = 0): Promise<NameAuction[]> {
  const { rows } = await searchDocuments(NAME_AUCTION_ID, true, 5);
  const listed = await Promise.all(
    rows.map(async (row) => {
      const auction = auctionFromRow(row);
      return auction &&
        auction.terms.end >= since &&
        (await isBySeller(row, auction))
        ? auction
        : null;
    })
  );
  const found = new Map<string, NameAuction>();
  for (const auction of listed)
    if (auction && !found.has(auction.name)) found.set(auction.name, auction);
  // What this session started shows until the search has it.
  for (const [name, auction] of startedHere) {
    if (found.get(name)?.uid === auction.uid) startedHere.delete(name);
    else found.set(name, auction);
  }
  // What it ended is gone, though the search can list it a while longer. One
  // started since has another uid.
  for (const [name, uid] of endedHere)
    if (found.get(name)?.uid === uid) found.delete(name);
  return [...found.values()];
}

export interface BidsRead {
  /** Without those the chain is known to have had too late. */
  bids: NameBid[];
  /** Bids whose amounts the node hasn't got yet. */
  unread: UnreadBid[];
  /** False: there are more than can be read (over 1,000). */
  complete: boolean;
  /** When the node was asked. */
  at: number;
}

const bidCache = new Map<string, { at: number; read: Promise<BidsRead> }>();

/**
 * Rows the search has no metadata for, with it where the node finds it. A
 * bid by the seller or changed since doesn't count, whatever it says.
 */
async function withMetadata(rows: readonly QdnRow[], seller: string) {
  const missing: QdnRow[] = [];
  const full = await Promise.all(
    rows.map(async (row) => {
      const { latestSignature: signature, identifier } = row;
      if (
        row.metadata ||
        !identifier ||
        !signature ||
        row.name === seller ||
        Number(row.updated) > Number(row.created)
      )
        return row;
      const metadata = await fetchMetadata({
        service: 'DOCUMENT',
        name: row.name,
        identifier,
        signature,
      });
      if (metadata === undefined) missing.push(row);
      return metadata ? { ...row, metadata } : row;
    })
  );
  return { rows: full, missing };
}

/** Every bid on the auction (at most 1,000 rows), kept for a minute. */
export function fetchNameBids(
  auction: Pick<NameAuction, 'uid' | 'name'>,
  options: { fresh?: boolean } = {}
): Promise<BidsRead> {
  const hit = bidCache.get(auction.uid);
  const at = Date.now();
  if (!options.fresh && hit && at - hit.at < BIDS_TTL_MS) return hit.read;
  const prefix = nameBidPrefix(auction.uid);
  const read = (async (): Promise<BidsRead> => {
    const search = await searchDocuments(prefix, false, 10);
    const { rows, missing } = await withMetadata(search.rows, auction.name);
    const bids = bidsFromRows(rows, prefix, auction.name);
    // Bids placed here count until the search has them.
    const waiting = (placedHere.get(auction.uid) ?? []).filter(
      (bid) => !bids.some((one) => isSameBid(one, bid))
    );
    if (waiting.length) placedHere.set(auction.uid, waiting);
    else placedHere.delete(auction.uid);
    const unread: UnreadBid[] = [];
    for (const row of missing) {
      const id = row.identifier ?? '';
      const created = Number(row.created);
      const signature = row.latestSignature;
      const mine = waiting.find((bid) =>
        isSameBid(bid, { id, bidder: row.name })
      );
      // What it says is known here.
      if (mine)
        bids.push({
          id,
          bidder: mine.bidder,
          amount: mine.amount,
          created,
          signature,
        });
      else unread.push({ bidder: row.name, created, signature });
    }
    for (const bid of waiting)
      if (!bids.some((one) => isSameBid(one, bid)))
        bids.push({ ...bid, unlisted: true });
    return {
      bids: bids.filter((bid) => !isLateBid(bid)),
      unread,
      complete: search.complete,
      at,
    };
  })();
  bidCache.set(auction.uid, { at, read });
  read.catch(() => {
    if (bidCache.get(auction.uid)?.read === read) bidCache.delete(auction.uid);
  });
  return read;
}

/**
 * How the auction stands by the bids the node has right now; once it ended,
 * by those that count on the chain. Null when that can't be told: the node
 * didn't say, or there are more than can be read.
 */
export async function freshStanding(
  auction: NameAuction,
  now = Date.now()
): Promise<AuctionState | null> {
  const { name, terms } = auction;
  try {
    const read = await fetchNameBids(auction, { fresh: true });
    if (!read.complete) return null;
    const state = auctionState(terms, read.bids, now, name);
    if (state.phase !== 'ended') return state;
    const bids = await bidsOnChain(terms, read, name, now);
    return bids && auctionState(terms, bids, now, name);
  } catch (error) {
    console.error(error);
    return null;
  }
}

export function resetAuctionCaches(): void {
  bidCache.clear();
  startedHere.clear();
  endedHere.clear();
  placedHere.clear();
}

// ------------------------------------------------------------ writing

/** Auctions started in this session, by name, shown until a search lists them. */
const startedHere = new Map<string, NameAuction>();
/** The auctions this session ended: each name with the auction's uid. */
const endedHere = new Map<string, string>();
/** Bids placed in this session, by auction uid, until a search lists them. */
const placedHere = new Map<string, Bid[]>();

const ALPHANUMERIC =
  'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';

/** Letters and digits at random, as Q-Shop's uids. */
export function randomUid(length: number): string {
  const bytes = crypto.getRandomValues(new Uint8Array(length));
  return Array.from(bytes, (b) => ALPHANUMERIC[b % ALPHANUMERIC.length]).join(
    ''
  );
}

/** The listing's description: its terms, so one search lists every auction. */
export function auctionDescription(
  uid: string,
  owner: string,
  terms: AuctionTerms
): string {
  return [
    `nameauc:${uid}`,
    `s:${terms.start}`,
    `e:${terms.end}`,
    `b:${amountString(terms.startingBid)}`,
    ...(terms.reserve !== undefined
      ? [`r:${amountString(terms.reserve)}`]
      : []),
    ...(terms.buyNow !== undefined ? [`n:${amountString(terms.buyNow)}`] : []),
    `x:${terms.extendMinutes}`,
    `o:${owner}`,
  ].join(';');
}

/** The listing's publish, under the name for auction. */
export function auctionPublish(args: {
  name: string;
  owner: string;
  uid: string;
  terms: AuctionTerms;
  now: number;
}) {
  return {
    action: 'PUBLISH_QDN_RESOURCE',
    name: args.name,
    service: 'DOCUMENT',
    identifier: NAME_AUCTION_ID,
    filename: 'auction.json',
    data64: jsonToBase64({
      v: 1,
      name: args.name,
      owner: args.owner,
      uid: args.uid,
      terms: args.terms,
      created: args.now,
    }),
    title: NAME_AUCTION_TITLE,
    description: auctionDescription(args.uid, args.owner, args.terms),
  };
}

/** Ending an auction with no bids: a tombstone over the listing. */
export function auctionEndPublish(name: string) {
  return {
    action: 'PUBLISH_QDN_RESOURCE',
    name,
    service: 'DOCUMENT',
    identifier: NAME_AUCTION_ID,
    filename: 'auction.json',
    data64: jsonToBase64({ deleted: true }),
    title: DELETED,
    description: DELETED,
    tags: [DELETED],
  };
}

export function bidDescription(amount: number, name: string): string {
  return `bid:${amountString(amount)};to:${encodeURIComponent(name)}`;
}

/** A bid's publish, under the bidder's name. */
export function bidPublish(args: {
  bidder: string;
  auction: Pick<NameAuction, 'name' | 'uid'>;
  amount: number;
  uid: string;
  now: number;
}) {
  const amount = roundQort(args.amount);
  const identifier = `${nameBidPrefix(args.auction.uid)}${args.uid}`;
  return {
    identifier,
    request: {
      action: 'PUBLISH_QDN_RESOURCE',
      name: args.bidder,
      service: 'DOCUMENT',
      identifier,
      filename: 'bid.json',
      data64: jsonToBase64({
        v: 1,
        name: args.auction.name,
        auction: args.auction.uid,
        amount,
        coin: 'QORT',
        created: args.now,
      }),
      title: BID_TITLE,
      description: bidDescription(amount, args.auction.name),
    },
  };
}

export type PublishOutcome =
  | { kind: 'sent' }
  | { kind: 'declined' }
  | { kind: 'failed'; message: string };

/** One publish through Hub, which asks the user to confirm it. */
async function publish(request: object): Promise<PublishOutcome> {
  try {
    // qapp-core's types list `base64` and files; Hub takes `data64` as well.
    await qortalRequest(
      request as unknown as Parameters<typeof qortalRequest>[0]
    );
    return { kind: 'sent' };
  } catch (error) {
    if (isHubDecline(error)) return { kind: 'declined' };
    return { kind: 'failed', message: hubMessage(error) };
  }
}

/** Lists the name for auction; it shows here at once, elsewhere once QDN has it. */
export async function startAuction(args: {
  name: string;
  owner: string;
  terms: AuctionTerms;
  now?: number;
}): Promise<PublishOutcome> {
  const now = args.now ?? Date.now();
  const uid = randomUid(8);
  const outcome = await publish(auctionPublish({ ...args, uid, now }));
  if (outcome.kind === 'sent') {
    startedHere.set(args.name, {
      name: args.name,
      uid,
      owner: args.owner,
      terms: args.terms,
      created: now,
    });
  }
  return outcome;
}

export type EndOutcome =
  | PublishOutcome
  /** Someone has bid: it runs on, or it has a winner. */
  | { kind: 'has_bids' }
  /** The node couldn't give the bids. */
  | { kind: 'unread' };

/**
 * Ends an auction nobody has bid on, or that ended without a winner. The
 * latest bids are read first, as someone may have bid since they were shown.
 */
export async function endAuction(
  auction: NameAuction,
  now = Date.now()
): Promise<EndOutcome> {
  const state = await freshStanding(auction, now);
  if (!state) return { kind: 'unread' };
  if (state.phase === 'ended' ? state.winner : state.accepted.length)
    return { kind: 'has_bids' };
  const outcome = await publish(auctionEndPublish(auction.name));
  if (outcome.kind === 'sent') {
    startedHere.delete(auction.name);
    endedHere.set(auction.name, auction.uid);
  }
  return outcome;
}

export type BidOutcome =
  | { kind: 'placed'; bid: Bid }
  | { kind: 'declined' }
  /** Someone bid meanwhile: the least is now `state.minNext`. */
  | { kind: 'outbid'; state: AuctionState }
  /** It ended (or hasn't opened) by the latest bids. */
  | { kind: 'closed'; state: AuctionState }
  /** More bids than can be read (1,000): its result can't be checked here. */
  | { kind: 'too_many' }
  | { kind: 'failed'; reason: 'node' | 'amount' | 'publish'; message?: string };

const EPSILON = 1e-9;

/**
 * Places a bid: the latest bids first (someone may have bid meanwhile, or it
 * may have ended), then the publish under the bidder's name, which Hub asks
 * them to confirm.
 */
export async function placeBid(args: {
  auction: NameAuction;
  bidder: string;
  amount: number;
  now?: () => number;
}): Promise<BidOutcome> {
  const clock = args.now ?? Date.now;
  if (!(args.amount > 0) || args.amount > MAX_BID)
    return { kind: 'failed', reason: 'amount' };
  let read: { bids: Bid[]; complete: boolean };
  try {
    read = await fetchNameBids(args.auction, { fresh: true });
  } catch {
    return { kind: 'failed', reason: 'node' };
  }
  if (!read.complete) return { kind: 'too_many' };
  const state = auctionState(
    args.auction.terms,
    read.bids,
    clock(),
    args.auction.name
  );
  if (state.phase !== 'live') return { kind: 'closed', state };
  if (args.amount + EPSILON < state.minNext) return { kind: 'outbid', state };
  const now = clock();
  const built = bidPublish({
    bidder: args.bidder,
    auction: args.auction,
    amount: args.amount,
    uid: randomUid(6),
    now,
  });
  const outcome = await publish(built.request);
  if (outcome.kind === 'declined') return outcome;
  if (outcome.kind === 'failed')
    return { kind: 'failed', reason: 'publish', message: outcome.message };
  const bid: Bid = {
    id: built.identifier,
    bidder: args.bidder,
    amount: roundQort(args.amount),
    created: now,
  };
  placedHere.set(args.auction.uid, [
    ...(placedHere.get(args.auction.uid) ?? []),
    bid,
  ]);
  bidCache.delete(args.auction.uid);
  return { kind: 'placed', bid };
}
