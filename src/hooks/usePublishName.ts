import { useAtomValue } from 'jotai';
import { useGlobal } from 'qapp-core';
import {
  namesAtom,
  namesStatusAtom,
  primaryNameAtom,
} from '../state/global/names';

/**
 * The name the account publishes under: the one picked in Hub's account menu,
 * which is what Hub gives every Q-App, or else its primary name. Core's own
 * rules (what can be sold, renamed or bought) follow the primary name only.
 */
export function usePublishName(): string {
  const chosen = useGlobal().auth?.name ?? '';
  const names = useAtomValue(namesAtom);
  const primaryName = useAtomValue(primaryNameAtom);
  const read = useAtomValue(namesStatusAtom) === 'ready' || names.length > 0;
  // Hub may still hold a name that was sold; until the names are read, it is
  // the only one to ask.
  const usable = !read || names.some((item) => item.name === chosen);
  return (usable && chosen) || primaryName;
}
