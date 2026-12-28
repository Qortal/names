import { useAtomValue } from 'jotai';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Availability } from '../interfaces';
import { namesOnTheirWayAtom } from '../state/global/names';
import {
  looksLikeAddress,
  nameProblem,
  NameProblem,
  normalizeName,
} from '../utils/nameRules';

export type NameCheck = {
  status: Availability;
  /** Why the name is INVALID; waiting: this account already sent for it. */
  problem: NameProblem | 'address' | 'same' | 'waiting' | null;
  /** The registered name a NOT_AVAILABLE name matches (it may be spelt differently). */
  takenBy: string | null;
  /** The spelling Core would accept, when the problem is the form. */
  suggestion: string | null;
};

const EMPTY: NameCheck = {
  status: Availability.NULL,
  problem: null,
  takenBy: null,
  suggestion: null,
};

async function isValidAddress(name: string): Promise<boolean> {
  const res = await fetch(`/addresses/validate/${encodeURIComponent(name)}`);
  if (!res.ok) throw new Error(`address check failed: ${res.status}`);
  return (await res.text()).trim() === 'true';
}

/**
 * Asks Core whether a name is free. Core looks names up by their reduced
 * form (case, accents and look-alike characters folded), so a look-alike of
 * a registered name comes back as that name, and counts as taken. When
 * renaming, `currentName` may come back: Core allows a rename that only
 * changes how the name is spelt.
 */
export async function checkName(
  name: string,
  currentName?: string
): Promise<NameCheck> {
  if (looksLikeAddress(name) && (await isValidAddress(name))) {
    return { ...EMPTY, status: Availability.INVALID, problem: 'address' };
  }
  const res = await fetch(`/names/${encodeURIComponent(name)}`);
  const data = await res.json();
  if (data && typeof data.name === 'string') {
    if (currentName && data.name === currentName) {
      return { ...EMPTY, status: Availability.AVAILABLE };
    }
    return { ...EMPTY, status: Availability.NOT_AVAILABLE, takenBy: data.name };
  }
  // NAME_UNKNOWN. Core translates `message` to the browser's language, so
  // only the code is reliable.
  if (data?.error === 401) {
    return { ...EMPTY, status: Availability.AVAILABLE };
  }
  throw new Error(data?.message || `name check failed: ${res.status}`);
}

/**
 * Debounced check of the name being typed. Names Core would refuse are
 * INVALID without a request, and an answer that arrives after the name
 * changed again is dropped.
 */
export function useNameAvailability(
  name: string,
  currentName?: string,
  delayMs = 500
) {
  const [check, setCheck] = useState<NameCheck>(EMPTY);
  const [attempt, setAttempt] = useState(0);
  const ticketRef = useRef(0);
  // Core knows a name only once it is in a block.
  const onItsWay = useAtomValue(namesOnTheirWayAtom).has(
    name.trim().toLowerCase()
  );

  useEffect(() => {
    const typed = name.trim();
    const ticket = ++ticketRef.current;
    if (!typed) {
      setCheck(EMPTY);
      return;
    }
    const problem = nameProblem(typed);
    if (problem) {
      setCheck({
        ...EMPTY,
        status: Availability.INVALID,
        problem,
        suggestion: problem === 'form' ? normalizeName(typed) : null,
      });
      return;
    }
    if (currentName && typed === currentName) {
      setCheck({ ...EMPTY, status: Availability.INVALID, problem: 'same' });
      return;
    }
    if (onItsWay) {
      setCheck({ ...EMPTY, status: Availability.INVALID, problem: 'waiting' });
      return;
    }
    setCheck({ ...EMPTY, status: Availability.LOADING });
    const handle = setTimeout(async () => {
      let result: NameCheck;
      try {
        result = await checkName(typed, currentName);
      } catch (error) {
        console.error(error);
        result = { ...EMPTY, status: Availability.ERROR };
      }
      if (ticketRef.current === ticket) setCheck(result);
    }, delayMs);
    return () => clearTimeout(handle);
  }, [name, currentName, delayMs, attempt, onItsWay]);

  const retry = useCallback(() => setAttempt((n) => n + 1), []);

  return { ...check, retry };
}
