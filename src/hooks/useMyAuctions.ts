import { useMemo } from 'react';
import type { NameAuction } from '../api/auctions';
import { useNameAuctions } from './useNameAuctions';

/**
 * The account's own auctions, by name: listed by this address and running,
 * or ended within the week the market still shows them (the winner is
 * handed the name from there).
 */
export function useMyAuctions(
  address: string
): ReadonlyMap<string, NameAuction> {
  const auctions = useNameAuctions(!!address);
  return useMemo(
    () =>
      new Map(
        auctions
          .filter((auction) => auction.owner === address)
          .map((auction) => [auction.name, auction])
      ),
    [auctions, address]
  );
}
