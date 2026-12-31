import type { TFunction } from 'i18next';
import type { NameTx } from '../state/global/names';

/** What a transaction on a name does, such as "renaming bob to robert". */
export function describeTx(
  tx: NameTx,
  t: TFunction,
  options: { postProcess?: string } = {}
): string {
  return t(`core:pending.${tx.type}`, {
    name: tx.name,
    ...(tx.type === 'UPDATE_NAME' && { newName: tx.newName }),
    ...options,
  });
}
