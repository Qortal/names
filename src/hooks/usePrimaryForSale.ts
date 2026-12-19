import { useAtomValue } from 'jotai';
import { useMemo } from 'react';
import {
  forSaleAtom,
  pendingTxsAtom,
  primaryNameAtom,
} from '../state/global/names';

/**
 * Whether the account's primary name is for sale, or a sale of it is waiting
 * for a block: Core refuses the account's BUY_NAME and REGISTER_NAME then.
 */
export function usePrimaryForSale(): boolean {
  const primaryName = useAtomValue(primaryNameAtom);
  const namesForSale = useAtomValue(forSaleAtom);
  const pendingTxs = useAtomValue(pendingTxsAtom);
  return useMemo(() => {
    if (!primaryName) return false;
    const sellingPrimary = Object.values(pendingTxs?.['SELL_NAME'] ?? {}).some(
      (tx) => tx?.name === primaryName
    );
    return (
      sellingPrimary || namesForSale.some((item) => item.name === primaryName)
    );
  }, [pendingTxs, primaryName, namesForSale]);
}
