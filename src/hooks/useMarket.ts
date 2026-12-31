import { useAtomValue } from 'jotai';
import { useEffect, useMemo, useRef, useState } from 'react';
import { auctionKey, type NameAuction } from '../api/auctions';
import {
  fetchListingTimes,
  fetchNameState,
  type NameState,
} from '../api/names';
import { forSaleAtom, forSaleStatusAtom } from '../state/global/names';
import { marketItems, type MarketItem } from '../utils/market';
import { useNameAuctions } from './useNameAuctions';

type AuctionEntry = { auction: NameAuction; state: NameState | null };

/**
 * The auctions, each with its name as Core has it now (four at a time), or
 * as it was in `last` when Core can't say.
 */
async function withStates(
  auctions: readonly NameAuction[],
  last: readonly AuctionEntry[]
): Promise<AuctionEntry[]> {
  const known = new Map(
    last.map((entry) => [auctionKey(entry.auction), entry.state])
  );
  const entries: AuctionEntry[] = [];
  for (let i = 0; i < auctions.length; i += 4) {
    const batch = auctions.slice(i, i + 4);
    const states = await Promise.all(
      batch.map((auction) => fetchNameState(auction.name))
    );
    batch.forEach((auction, j) =>
      entries.push({
        auction,
        state: states[j] ?? known.get(auctionKey(auction)) ?? null,
      })
    );
  }
  return entries;
}

/**
 * Names for sale: Core's listings joined with the name auctions, both read
 * again every two minutes. When each was listed comes from the latest
 * SELL_NAME transactions; a name that turns up later in this session counts
 * as listed then.
 */
export function useMarket(): { items: MarketItem[]; auctions: number } {
  const listings = useAtomValue(forSaleAtom);
  const status = useAtomValue(forSaleStatusAtom);
  const listed = useNameAuctions();
  const [auctions, setAuctions] = useState<AuctionEntry[]>([]);
  const last = useRef(auctions);
  const [times, setTimes] = useState<Map<string, number>>(() => new Map());
  const known = useRef<Set<string> | null>(null);
  const firstSeen = useRef(new Map<string, number>());

  useEffect(() => {
    let alive = true;
    void withStates(listed, last.current).then((entries) => {
      if (!alive) return;
      last.current = entries;
      setAuctions(entries);
    });
    return () => {
      alive = false;
    };
  }, [listed]);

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
