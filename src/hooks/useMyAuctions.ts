import { useAtomValue } from 'jotai';
import { useEffect, useState } from 'react';
import { fetchNameAuctions, type NameAuction } from '../api/auctions';
import { auctionsVersionAtom } from '../state/global/names';
import { ENDED_AUCTION_SHOWN_MS } from '../utils/market';

const NONE: ReadonlyMap<string, NameAuction> = new Map();

/**
 * The account's own auctions, by name: listed by this address and running,
 * or ended within the week the market still shows them (the winner is
 * handed the name from there). Read again after this session changes one.
 */
export function useMyAuctions(
  address: string
): ReadonlyMap<string, NameAuction> {
  const version = useAtomValue(auctionsVersionAtom);
  const [found, setFound] = useState<{
    address: string;
    auctions: ReadonlyMap<string, NameAuction>;
  } | null>(null);

  useEffect(() => {
    if (!address) return;
    let alive = true;
    fetchNameAuctions().then(
      (list) => {
        if (!alive) return;
        const now = Date.now();
        setFound({
          address,
          auctions: new Map(
            list
              .filter(
                (auction) =>
                  auction.owner === address &&
                  now <= auction.terms.end + ENDED_AUCTION_SHOWN_MS
              )
              .map((auction) => [auction.name, auction])
          ),
        });
      },
      // Without them the names still show; their guards then rest on Core.
      (error) => console.error(error)
    );
    return () => {
      alive = false;
    };
  }, [address, version]);

  return found?.address === address ? found.auctions : NONE;
}
