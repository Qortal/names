import { useGlobal } from 'qapp-core';
import { useEffect, useState } from 'react';
import { fetchOpenOffer, type Gift } from '../api/gifts';

/** The account's offer of the name that can still be accepted; null without one. */
export function useOpenOffer(name: string, enabled: boolean): Gift | null {
  const address = useGlobal().auth?.address;
  const [offer, setOffer] = useState<Gift | null>(null);
  useEffect(() => {
    setOffer(null);
    if (!enabled || !name || !address) return;
    let alive = true;
    fetchOpenOffer(name, address).then(
      (found) => alive && setOffer(found),
      (error) => console.error(error)
    );
    return () => {
      alive = false;
    };
  }, [name, address, enabled]);
  return offer;
}
