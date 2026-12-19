import { useAtomValue } from 'jotai';
import { useEffect, useMemo, useRef, useState } from 'react';
import { fetchNameAuctions, type NameAuction } from '../api/auctions';
import {
  fetchListingTimes,
  fetchNameState,
  type NameState,
} from '../api/names';
import {
  auctionsVersionAtom,
  forSaleAtom,
  forSaleStatusAtom,
} from '../state/global/names';
import {
  ENDED_AUCTION_SHOWN_MS,
  marketItems,
  type MarketItem,
} from '../utils/market';

type AuctionEntry = { auction: NameAuction; state: NameState | null };

/** Recent auctions, each with its name as Core has it now (four at a time). */
async function loadAuctions(): Promise<AuctionEntry[]> {
  const now = Date.now();
  const recent = (await fetchNameAuctions()).filter(
    (auction) => now <= auction.terms.end + ENDED_AUCTION_SHOWN_MS
  );
  const entries: AuctionEntry[] = [];
  for (let i = 0; i < recent.length; i += 4) {
    const batch = recent.slice(i, i + 4);
    const states = await Promise.all(
      batch.map((auction) => fetchNameState(auction.name))
    );
    batch.forEach((auction, j) =>
      entries.push({ auction, state: states[j] ?? null })
    );
  }
  return entries;
}

/**
 * Names for sale: Core's listings (the app's list, refreshed every two
 * minutes) joined with the name auctions (Names' and Q-Shop's), read when
 * the page opens and again after this session changes one. When each was
 * listed comes from the latest SELL_NAME transactions; a name that turns up
 * later in this session counts as listed then.
 */
export function useMarket(): { items: MarketItem[]; auctions: number } {
  const listings = useAtomValue(forSaleAtom);
  const status = useAtomValue(forSaleStatusAtom);
  const auctionsVersion = useAtomValue(auctionsVersionAtom);
  const [auctions, setAuctions] = useState<AuctionEntry[]>([]);
  const [times, setTimes] = useState<Map<string, number>>(() => new Map());
  const known = useRef<Set<string> | null>(null);
  const firstSeen = useRef(new Map<string, number>());

  useEffect(() => {
    let alive = true;
    // Without them the page still lists every name at its price.
    loadAuctions().then(
      (entries) => alive && setAuctions(entries),
      (error) => console.error(error)
    );
    return () => {
      alive = false;
    };
  }, [auctionsVersion]);

  useEffect(() => {
    let alive = true;
    fetchListingTimes().then(
      (found) => alive && setTimes(found),
      (error) => console.error(error)
    );
    return () => {
      alive = false;
    };
  }, []);

  const items = useMemo(() => {
    if (status === 'ready') {
      if (!known.current) {
        known.current = new Set(listings.map((listing) => listing.name));
      } else {
        for (const listing of listings) {
          if (known.current.has(listing.name)) continue;
          known.current.add(listing.name);
          firstSeen.current.set(listing.name, Date.now());
        }
      }
    }
    const listedAt = (name: string) =>
      times.get(name) ?? firstSeen.current.get(name) ?? 0;
    return marketItems(listings, auctions, listedAt, Date.now());
  }, [listings, status, auctions, times]);

  const auctionCount = useMemo(
    () => items.filter((item) => item.auction).length,
    [items]
  );
  return { items, auctions: auctionCount };
}
