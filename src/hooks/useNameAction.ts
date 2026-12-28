import { useSetAtom } from 'jotai';
import { dismissToast, showError, showLoading, showSuccess } from 'qapp-core';
import { useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { trackTxAtom } from '../state/global/names';

/** The five actions on a name, as Hub takes them. */
export type NameAction =
  | { action: 'REGISTER_NAME'; name: string }
  | { action: 'UPDATE_NAME'; oldName: string; newName: string }
  | { action: 'SELL_NAME'; nameForSale: string; salePrice: number }
  | { action: 'CANCEL_SELL_NAME'; nameForSale: string }
  | { action: 'BUY_NAME'; nameForSale: string };

/** What each says while it is sent, once it was, and when it wasn't. */
const TEXTS = {
  REGISTER_NAME: {
    loading: 'core:new_name.responses.loading',
    success: 'core:new_name.responses.success',
    error: 'core:new_name.responses.error',
  },
  UPDATE_NAME: {
    loading: 'core:update_name.responses.loading',
    success: 'core:update_name.responses.success',
    error: 'core:update_name.responses.error',
  },
  SELL_NAME: {
    loading: 'core:sell_name.responses.loading',
    success: 'core:sell_name.responses.success',
    error: 'core:sell_name.responses.error2',
  },
  CANCEL_SELL_NAME: {
    loading: 'core:cancel_name.responses.loading',
    success: 'core:cancel_name.responses.success',
    error: 'core:cancel_name.responses.error',
  },
  BUY_NAME: {
    loading: 'core:market.responses.loading',
    success: 'core:market.responses.success',
    error: 'core:market.responses.error',
  },
} as const;

/**
 * Sends one of the actions on a name: Hub asks the person, signs it and sends
 * it. It says how that went, and keeps the transaction in the waiting list
 * until a block has it (state/contexts/PendingTxsProvider). Resolves to
 * whether it was sent.
 */
export function useNameAction() {
  const { t } = useTranslation(['core']);
  const track = useSetAtom(trackTxAtom);

  return useCallback(
    async (action: NameAction): Promise<boolean> => {
      const cap = { postProcess: 'capitalizeFirstChar' };
      const texts = TEXTS[action.action];
      const loadId = showLoading(t(texts.loading, cap));
      try {
        const res = await qortalRequest(action);
        track({ ...res, type: action.action });
        showSuccess(t(texts.success, cap));
        return true;
      } catch (error) {
        showError(error instanceof Error ? error.message : t(texts.error, cap));
        return false;
      } finally {
        dismissToast(loadId);
      }
    },
    [t, track]
  );
}
