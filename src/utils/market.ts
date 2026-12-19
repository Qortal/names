import type { NameAuction } from '../api/auctions';
import type { NameState } from '../api/names';
import type { NamesForSale } from '../state/global/names';

/** An auction stays listed this long after it ends, so its winner finds it. */
export const ENDED_AUCTION_SHOWN_MS = 7 * 86_400_000;

export interface MarketItem {
  name: string;
  /** Its price on chain when it is for sale at one (BUY_NAME), in QORT. */
  price: number | null;
  /** The seller's address ('' when Core didn't say). */
  owner: string;
  /** A Q-Shop auction of the name, when one runs or ended within a week. */
  auction: NameAuction | null;
  /** When it was listed, as far as this session knows (0: long ago). */
  listedAt: number;
  registered?: number;
}

/**
 * One list from Core's listings and Q-Shop's auctions. A name both for sale
 * and in an auction is one item. An auction counts only while its seller
 * still owns the name, and for a week after it ends.
 */
export function marketItems(
  listings: readonly NamesForSale[],
  auctions: ReadonlyArray<{ auction: NameAuction; state: NameState | null }>,
  listedAt: (name: string) => number,
  now: number
): MarketItem[] {
  const items = new Map<string, MarketItem>();
  for (const listing of listings) {
    const price = Number(listing.salePrice);
    if (!listing?.name || !Number.isFinite(price) || price <= 0) continue;
    items.set(listing.name, {
      name: listing.name,
      price,
      owner: listing.owner ?? '',
      auction: null,
      listedAt: listedAt(listing.name),
      ...(listing.registered ? { registered: listing.registered } : {}),
    });
  }
  for (const { auction, state } of auctions) {
    if (
      !state ||
      state.owner !== auction.owner ||
      now > auction.terms.end + ENDED_AUCTION_SHOWN_MS
    )
      continue;
    const listed = items.get(auction.name);
    items.set(auction.name, {
      name: auction.name,
      price: state.forSale ? state.price : null,
      owner: auction.owner,
      auction,
      listedAt: Math.max(auction.created, listed?.listedAt ?? 0),
      ...(listed?.registered ? { registered: listed.registered } : {}),
    });
  }
  return [...items.values()];
}

export type MarketSort =
  | 'newest'
  | 'price_low'
  | 'price_high'
  | 'name'
  | 'shortest';
export const MARKET_SORTS: MarketSort[] = [
  'newest',
  'price_low',
  'price_high',
  'name',
  'shortest',
];

/** Everything, names at a price, or auctions. */
export type MarketKind = 'all' | 'price' | 'auction';

/** An item's price for sorting: its price, or its auction's starting bid. */
function sortPrice(item: MarketItem): number {
  if (item.auction) return item.auction.terms.startingBid;
  return item.price ?? Number.POSITIVE_INFINITY;
}

const byName = (a: MarketItem, b: MarketItem) =>
  a.name.localeCompare(b.name, undefined, { sensitivity: 'base' });

/** Characters as people count them, so an emoji counts once. */
const length = (name: string) => [...name].length;

export function filterAndSortMarket(
  items: readonly MarketItem[],
  query: { text: string; kind: MarketKind; sort: MarketSort }
): MarketItem[] {
  const text = query.text.trim().toLowerCase();
  const list = items.filter(
    (item) =>
      (!text || item.name.toLowerCase().includes(text)) &&
      (query.kind === 'all' ||
        (query.kind === 'auction'
          ? item.auction !== null
          : item.auction === null && item.price !== null))
  );
  switch (query.sort) {
    case 'price_low':
      return list.sort((a, b) => sortPrice(a) - sortPrice(b) || byName(a, b));
    case 'price_high':
      return list.sort((a, b) => sortPrice(b) - sortPrice(a) || byName(a, b));
    case 'name':
      return list.sort(byName);
    case 'shortest':
      return list.sort(
        (a, b) => length(a.name) - length(b.name) || byName(a, b)
      );
    default:
      return list.sort((a, b) => b.listedAt - a.listedAt || byName(a, b));
  }
}
