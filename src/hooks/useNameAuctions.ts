import { useAtomValue } from 'jotai';
import { useState } from 'react';
import { fetchNameAuctions, type NameAuction } from '../api/auctions';
import { auctionsVersionAtom } from '../state/global/names';
import { ENDED_AUCTION_SHOWN_MS } from '../utils/market';
import { useVisiblePolling } from './useVisiblePolling';

/** As often as the names for sale. */
const READ_AGAIN_MS = 2 * 60_000;
/** The first wait after a read that failed. */
const RETRY_MS = 15_000;

const NONE: readonly NameAuction[] = [];

/**
 * The name auctions (Names' and Q-Shop's) that run, or ended within the week
 * they stay listed. Read at once, after this session changes one, and every
 * two minutes; a read that fails keeps what was there, and is tried again.
 */
export function useNameAuctions(enabled = true): readonly NameAuction[] {
  const version = useAtomValue(auctionsVersionAtom);
  const [auctions, setAuctions] = useState(NONE);
  useVisiblePolling(
    async () => {
      const listed = await fetchNameAuctions();
      const now = Date.now();
      setAuctions(
        listed.filter(
          (auction) => now <= auction.terms.end + ENDED_AUCTION_SHOWN_MS
        )
      );
    },
    READ_AGAIN_MS,
    enabled,
    { retryMs: RETRY_MS, resetKey: version }
  );
  return auctions;
}
