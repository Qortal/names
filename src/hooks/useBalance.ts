import { useAtomValue } from 'jotai';
import { useGlobal } from 'qapp-core';
import { balanceAtom } from '../state/global/names';

/**
 * The account's QORT as the node last gave it (read by useHandleNameData);
 * null until it has.
 */
export function useBalance(): number | null {
  const { address } = useGlobal().auth;
  const balance = useAtomValue(balanceAtom);
  return balance && balance.address === address ? balance.value : null;
}
