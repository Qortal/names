import { useEffect, useState } from 'react';

/**
 * The time now, updated every `intervalMs` while `enabled`, and at once when
 * `resetKey` changes (a list that just gained something dated now).
 */
export function useNow(
  intervalMs: number,
  enabled = true,
  resetKey?: unknown
): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!enabled) return;
    setNow(Date.now());
    const id = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(id);
  }, [intervalMs, enabled, resetKey]);
  return now;
}
