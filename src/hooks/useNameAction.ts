import { useSetAtom, useStore } from 'jotai';
import {
  dismissToast,
  showError,
  showLoading,
  showSuccess,
  useGlobal,
} from 'qapp-core';
import { useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { nameIn, sendNameAction, type NameAction } from '../api/nameActions';
import { askedNamesAtom, trackTxAtom } from '../state/global/names';
import { describeTx } from '../utils/describeTx';

/** What each says while it is sent, and when it wasn't. */
const TEXTS = {
  REGISTER_NAME: {
    loading: 'core:new_name.responses.loading',
    error: 'core:new_name.responses.error',
  },
  UPDATE_NAME: {
    loading: 'core:update_name.responses.loading',
    error: 'core:update_name.responses.error',
  },
  SELL_NAME: {
    loading: 'core:sell_name.responses.loading',
    error: 'core:sell_name.responses.error2',
  },
  CANCEL_SELL_NAME: {
    loading: 'core:cancel_name.responses.loading',
    error: 'core:cancel_name.responses.error',
  },
  BUY_NAME: {
    loading: 'core:market.responses.loading',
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
 * in the list too, where the node is asked for it. While Hub is asking about
 * a name, nothing more is sent for it: both could be approved, and Core would
 * keep the second for a day, though no block can take it.
 */
export function useNameAction() {
  const { t } = useTranslation(['core']);
  const address = useGlobal().auth?.address ?? '';
  const track = useSetAtom(trackTxAtom);
  const store = useStore();

  return useCallback(
    async (action: NameAction): Promise<boolean> => {
      const cap = { postProcess: 'capitalizeFirstChar' };
      const texts = TEXTS[action.action];
      const name = nameIn(action);
      const asked = store.get(askedNamesAtom);
      if (asked.has(name)) return false;
      store.set(askedNamesAtom, new Set(asked).add(name));
      const loadId = showLoading(t(texts.loading, cap));
      try {
        const outcome = await sendNameAction(action, address);
        switch (outcome.kind) {
          case 'sent':
            track(outcome.tx);
            showSuccess(
              t('core:pending.sent', {
                what: describeTx(outcome.tx, t),
                ...cap,
              })
            );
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
        const rest = new Set(store.get(askedNamesAtom));
        rest.delete(name);
        store.set(askedNamesAtom, rest);
        dismissToast(loadId);
      }
    },
    [t, address, track, store]
  );
}
