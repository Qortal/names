import { useSetAtom } from 'jotai';
import {
  dismissToast,
  showError,
  showLoading,
  showSuccess,
  useGlobal,
} from 'qapp-core';
import { useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { sendNameAction, type NameAction } from '../api/nameActions';
import { trackTxAtom } from '../state/global/names';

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

/** Long enough to read what to do when no answer came. */
const NO_ANSWER_TOAST_MS = 15_000;

/**
 * Sends one of the actions on a name: Hub asks the person, signs it and sends
 * it. It says how that went, and keeps the transaction in the waiting list
 * until a block has it (state/contexts/PendingTxsProvider). Resolves to false
 * only when it wasn't sent: without an answer it may have been, so it waits
 * in the list too, where the node is asked for it.
 */
export function useNameAction() {
  const { t } = useTranslation(['core']);
  const address = useGlobal().auth?.address ?? '';
  const track = useSetAtom(trackTxAtom);

  return useCallback(
    async (action: NameAction): Promise<boolean> => {
      const cap = { postProcess: 'capitalizeFirstChar' };
      const texts = TEXTS[action.action];
      const loadId = showLoading(t(texts.loading, cap));
      try {
        const outcome = await sendNameAction(action, address);
        switch (outcome.kind) {
          case 'sent':
            track(outcome.tx);
            showSuccess(t(texts.success, cap));
            return true;
          case 'unknown':
            track(outcome.tx, 'UNANSWERED');
            showError(t('core:pending.no_answer', cap), NO_ANSWER_TOAST_MS);
            return true;
          case 'failed':
            showError(
              [t(texts.error, cap), outcome.message].filter(Boolean).join(': ')
            );
            return false;
          case 'declined':
            return false;
        }
      } finally {
        dismissToast(loadId);
      }
    },
    [t, address, track]
  );
}
