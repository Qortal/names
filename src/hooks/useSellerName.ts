import { useEffect, useState } from 'react';
import { primaryNameOf } from '../api/names';

/** The seller's primary name, or null while it loads or when there is none. */
export function useSellerName(owner: string): string | null {
  const [found, setFound] = useState<{
    owner: string;
    name: string | null;
  } | null>(null);
  useEffect(() => {
    if (!owner) return;
    let alive = true;
    primaryNameOf(owner).then((name) => alive && setFound({ owner, name }));
    return () => {
      alive = false;
    };
  }, [owner]);
  return found?.owner === owner ? found.name : null;
}
