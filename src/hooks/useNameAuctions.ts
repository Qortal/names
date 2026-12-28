import { useAtomValue } from 'jotai';
import { useEffect, useState } from 'react';
import { fetchNameAuctions, type NameAuction } from '../api/auctions';
import { auctionsVersionAtom } from '../state/global/names';
import { ENDED_AUCTION_SHOWN_MS } from '../utils/market';

/** As often as the names for sale. */
const READ_AGAIN_MS = 2 * 60_000;
/** After a read that failed. */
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

  useEffect(() => {
    if (!enabled) return;
    let alive = true;
    let again: ReturnType<typeof setTimeout>;
    const read = async () => {
      let next = READ_AGAIN_MS;
      try {
        const listed = await fetchNameAuctions();
        const now = Date.now();
        if (alive)
          setAuctions(
            listed.filter(
              (auction) => now <= auction.terms.end + ENDED_AUCTION_SHOWN_MS
            )
          );
      } catch (error) {
        console.error(error);
        next = RETRY_MS;
      }
      if (alive) again = setTimeout(() => void read(), next);
    };
    void read();
    return () => {
      alive = false;
      clearTimeout(again);
    };
  }, [enabled, version]);

  return auctions;
}
