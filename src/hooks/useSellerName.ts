import { useEffect, useState } from 'react';
import { primaryNameOf } from '../api/names';

/**
 * An account's primary name, or null while it loads or when there is none.
 * Also null when it is `handedOver`, a name one account sells or gives to
 * another: "X from X" doesn't tell who it is, so the caller shows the address.
 */
export function useSellerName(
  owner: string,
  handedOver?: string
): string | null {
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
  const name = found?.owner === owner ? found.name : null;
  return name === handedOver ? null : name;
}
