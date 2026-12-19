import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { fetchNameBids, type NameAuction } from '../api/auctions';
import {
  auctionState,
  type AuctionPhase,
  type AuctionState,
  type Bid,
} from '../utils/auctionRules';
import { formatTimeLeft } from '../utils/format';

export const LIVE_BIDS_MS = 30_000;

/**
 * An auction's standing from its bids: read once (bids are kept a minute),
 * or, with `live`, again every 30 s while shown. Null until the bids are in.
 */
export function useAuctionStanding(
  auction: NameAuction | null,
  now: number,
  live = false
): AuctionState | null {
  const [read, setRead] = useState<{ uid: string; bids: Bid[] } | null>(null);
  const uid = auction?.uid ?? '';
  const name = auction?.name ?? '';

  useEffect(() => {
    if (!uid) return;
    let alive = true;
    const load = (fresh: boolean) =>
      fetchNameBids({ uid, name }, { fresh }).then(
        (result) => alive && setRead({ uid, bids: result.bids }),
        (error) => {
          console.error(error);
          // Keep what was read; with nothing yet, show the starting bid.
          if (alive)
            setRead((prev) => (prev?.uid === uid ? prev : { uid, bids: [] }));
        }
      );
    load(false);
    const id = live ? setInterval(() => load(true), LIVE_BIDS_MS) : undefined;
    return () => {
      alive = false;
      if (id) clearInterval(id);
    };
  }, [uid, name, live]);

  if (!auction || read?.uid !== auction.uid) return null;
  // The name itself is the seller: a bid published under it never counts.
  return auctionState(auction.terms, read.bids, now, auction.name);
}

/** "Ends in 2 days", "Opens in 3 hours", "Ended". */
export function useAuctionTimeText() {
  const { t, i18n } = useTranslation(['core']);
  const cap = { postProcess: 'capitalizeFirstChar' };
  return (phase: AuctionPhase, start: number, end: number, now: number) => {
    if (phase === 'upcoming')
      return t('core:market.opens', {
        when: formatTimeLeft(start - now, i18n.language),
        ...cap,
      });
    if (phase === 'live')
      return t('core:market.ends', {
        when: formatTimeLeft(end - now, i18n.language),
        ...cap,
      });
    return t('core:market.ended', cap);
  };
}
