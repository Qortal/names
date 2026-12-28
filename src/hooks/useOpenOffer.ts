import { useGlobal } from 'qapp-core';
import { useCallback, useEffect, useState } from 'react';
import { fetchOpenOffer, type Gift } from '../api/gifts';

export type OpenOffer =
  | { kind: 'checking' }
  /** The node can't say. */
  | { kind: 'unknown' }
  | { kind: 'none' }
  /** It can still be accepted. */
  | { kind: 'offered'; gift: Gift };

const CHECKING: OpenOffer = { kind: 'checking' };

/** Whether the account offers the name to someone; `again` asks once more. */
export function useOpenOffer(name: string, enabled: boolean) {
  const address = useGlobal().auth?.address;
  const [offer, setOffer] = useState(CHECKING);
  const [asked, setAsked] = useState(0);
  useEffect(() => {
    setOffer(CHECKING);
    if (!enabled || !name || !address) return;
    let alive = true;
    fetchOpenOffer(name, address).then(
      (gift) =>
        alive && setOffer(gift ? { kind: 'offered', gift } : { kind: 'none' }),
      (error) => {
        console.error(error);
        if (alive) setOffer({ kind: 'unknown' });
      }
    );
    return () => {
      alive = false;
    };
  }, [name, address, enabled, asked]);
  const again = useCallback(() => setAsked((n) => n + 1), []);
  return { offer, again };
}
