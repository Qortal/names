/**
 * Name auctions run in Q-Shop, read only: Names shows them and never writes
 * auction data. Q-Shop lists an auction under the name itself, as DOCUMENT
 * `q-store-nameauction`, with its terms in the metadata description
 * (`nameauc:<uid>;s:<start>;e:<end>;b:<startingBid>;r:<reserve>?;
 * n:<buyNow>?;x:<extendMinutes>;o:<owner address>`), so one search lists
 * every auction. A bid is a DOCUMENT `q-store-namebid-<uid>-<bid uid>` under
 * the bidder's name, with `bid:<amount>;to:<name, URI-encoded>` in its
 * description. Who bid and when are Core's (the publishing name and
 * `created`); a bid republished later is marked edited and doesn't count
 * (src/utils/auctionRules.ts).
 */
import { roundQort, type AuctionTerms, type Bid } from '../utils/auctionRules';

export const NAME_AUCTION_ID = 'q-store-nameauction';
export const NAME_BID_BASE = 'q-store-namebid';
export const AUCTION_PAGE = 100;
export const BIDS_TTL_MS = 60_000;

/** A row of Core's /arbitrary/resources/search with metadata. */
export interface QdnRow {
  name: string;
  identifier?: string;
  service?: string;
  created?: number;
  updated?: number;
  metadata?: {
    title?: string;
    description?: string;
    tags?: string[];
  };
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
): Bid[] {
  const bids: Bid[] = [];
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

/** Every name auction listed (at most 500 listings), each name once. */
export async function fetchNameAuctions(): Promise<NameAuction[]> {
  const { rows } = await searchDocuments(NAME_AUCTION_ID, true, 5);
  const seen = new Set<string>();
  const out: NameAuction[] = [];
  for (const row of rows) {
    const auction = auctionFromRow(row);
    if (auction && !seen.has(auction.name)) {
      seen.add(auction.name);
      out.push(auction);
    }
  }
  return out;
}

const bidCache = new Map<
  string,
  { at: number; read: Promise<{ bids: Bid[]; complete: boolean }> }
>();

/** Every bid on the auction (at most 1,000 rows), kept for a minute. */
export function fetchNameBids(
  auction: Pick<NameAuction, 'uid' | 'name'>,
  options: { fresh?: boolean } = {}
): Promise<{ bids: Bid[]; complete: boolean }> {
  const hit = bidCache.get(auction.uid);
  if (!options.fresh && hit && Date.now() - hit.at < BIDS_TTL_MS)
    return hit.read;
  const prefix = nameBidPrefix(auction.uid);
  const read = searchDocuments(prefix, false, 10).then(
    ({ rows, complete }) => ({
      bids: bidsFromRows(rows, prefix, auction.name),
      complete,
    })
  );
  bidCache.set(auction.uid, { at: Date.now(), read });
  read.catch(() => {
    if (bidCache.get(auction.uid)?.read === read) bidCache.delete(auction.uid);
  });
  return read;
}

export function resetAuctionCaches(): void {
  bidCache.clear();
}
