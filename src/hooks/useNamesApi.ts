import { useEffect, useState } from 'react';
import { getUnitFee } from '../api/names';

/** The fee for one transaction type in QORT, or null until known. */
export function useUnitFee(txType: string): number | null {
  const [fee, setFee] = useState<number | null>(null);
  useEffect(() => {
    let cancelled = false;
    getUnitFee(txType)
      .then((value) => {
        if (!cancelled) setFee(value);
      })
      .catch(console.error);
    return () => {
      cancelled = true;
    };
  }, [txType]);
  return fee;
}
