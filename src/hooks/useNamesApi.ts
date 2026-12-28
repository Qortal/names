import { useEffect, useMemo, useState } from 'react';
import { useAtomValue } from 'jotai';
import { checkAvatars, getUnitFee, knownAvatar } from '../api/names';
import { refreshAtom } from '../state/global/names';

/** The wait before the node is asked again; it doubles each time, up to the most. */
const RETRY_MS = 15_000;
const MAX_RETRY_MS = 120_000;

/**
 * Asks until it is answered: what waits for it, such as an open dialog, may
 * stay for long. Returns how to stop asking.
 */
function untilAnswered(ask: () => Promise<void>): () => void {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let stopped = false;
  let wait = RETRY_MS;
  const run = () => {
    ask().catch((error) => {
      console.error(error);
      if (stopped) return;
      timer = setTimeout(run, wait);
      wait = Math.min(2 * wait, MAX_RETRY_MS);
    });
  };
  run();
  return () => {
    stopped = true;
    clearTimeout(timer);
  };
}

/** The fee for one transaction type in QORT, or null until known. */
export function useUnitFee(txType: string): number | null {
  const [fee, setFee] = useState<number | null>(null);
  useEffect(() => {
    let cancelled = false;
    const stop = untilAnswered(async () => {
      const value = await getUnitFee(txType);
      if (!cancelled) setFee(value);
    });
    return () => {
      cancelled = true;
      stop();
    };
  }, [txType]);
  return fee;
}

/** true or false per name; undefined while its check is still running. */
export type AvatarStatuses = Record<string, boolean | undefined>;

/**
 * Whether each name has an avatar: what the session already knows at once,
 * the rest after one batched search, asked for again when it fails. Checks
 * again when `refreshAtom` changes (after a publish).
 */
export function useAvatarStatuses(names: string[]): AvatarStatuses {
  const refresh = useAtomValue(refreshAtom);
  // Core collapses whitespace in names, so a name never contains a newline.
  const key = names.join('\n');
  const [statuses, setStatuses] = useState<AvatarStatuses>({});

  useEffect(() => {
    const list = key ? key.split('\n') : [];
    const showKnown = () => {
      const known: AvatarStatuses = {};
      for (const name of list) {
        const has = knownAvatar(name);
        if (has !== null) known[name] = has;
      }
      setStatuses(known);
    };
    showKnown();
    if (list.length === 0) return;
    let cancelled = false;
    const stop = untilAnswered(async () => {
      try {
        const map = await checkAvatars(list);
        if (!cancelled) setStatuses(Object.fromEntries(map));
      } catch (error) {
        if (!cancelled) showKnown();
        throw error;
      }
    });
    return () => {
      cancelled = true;
      stop();
    };
  }, [key, refresh]);

  return statuses;
}

/** One name's avatar status: true, false, or undefined while unknown. */
export function useAvatarStatus(name: string | undefined): boolean | undefined {
  const names = useMemo(() => (name ? [name] : []), [name]);
  const statuses = useAvatarStatuses(names);
  return name ? statuses[name] : undefined;
}
