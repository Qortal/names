// PendingTxsProvider.tsx
import { ReactNode, useCallback, useMemo, useRef } from 'react';
import { useAtom, useSetAtom, useStore } from 'jotai';
import { showError, useGlobal } from 'qapp-core';
import { useTranslation } from 'react-i18next';
import {
  applyTxAtom,
  type NameTransactions,
  type NameTx,
  pendingTxsAtom,
  TransactionCategory,
  trackTxAtom,
  untrackTxAtom,
} from '../global/names';
import { PendingTxsContext } from '../../hooks/useHandlePendingTxs';
import {
  fetchWaitingTxs,
  findSentTx,
  lastBlockTime,
  obstacleTo,
} from '../../api/nameActions';
import { knownAvatar, rememberAvatar } from '../../api/names';
import { useVisiblePolling } from '../../hooks/useVisiblePolling';
import { describeTx } from '../../utils/describeTx';
import { formatQort } from '../../utils/format';
import { TX_EXPIRY_MS } from '../../utils/sellNameTx';

/** Core's error code for a signature it doesn't have. */
const TRANSACTION_UNKNOWN = 311;
export const TX_CHECK_INTERVAL = 80_000;
/** How often the node is asked for what waits for a block. */
const WAITING_INTERVAL = 120_000;
/**
 * How long the node is asked for a transaction nobody said was sent. Hub's
 * approval closes after a minute, so by then it was sent or it wasn't.
 */
const LOOK_FOR_MS = 15 * 60_000;
/** Blocks come about every minute: one that waits longer may never get in. */
const HOLD_MS = 60 * 60_000;
/** Long enough to read what became of it. */
const GONE_TOAST_MS = 15_000;

export const PendingTxsProvider = ({ children }: { children: ReactNode }) => {
  const { t } = useTranslation(['core']);
  const address = useGlobal().auth?.address ?? '';
  const store = useStore();
  const [pendingTxs, setPendingTxs] = useAtom(pendingTxsAtom);
  const track = useSetAtom(trackTxAtom);
  const untrack = useSetAtom(untrackTxAtom);
  const applyTx = useSetAtom(applyTxAtom);
  /** Signatures that came to nothing: the node keeps some of them for a day. */
  const gone = useRef(new Set<string>());
  const hasPending = Object.values(pendingTxs).some(
    (txs) => txs && Object.keys(txs).length > 0
  );

  // The node knows what waits for a block: a reload forgets it here, and some
  // of it is sent elsewhere, such as a gift's sale by its recipient.
  const readWaiting = useCallback(async () => {
    for (const tx of await fetchWaitingTxs(address)) {
      const known = store.get(pendingTxsAtom)[tx.type]?.[tx.signature];
      if (known || gone.current.has(tx.signature)) continue;
      // Old ones may have come to nothing before the app was opened.
      const age = Date.now() - tx.timestamp;
      const obstacle = age > LOOK_FOR_MS ? await obstacleTo(tx) : null;
      if (obstacle?.kind === 'lost') gone.current.add(tx.signature);
      else track(tx, obstacle || age > HOLD_MS ? 'STUCK' : 'PENDING');
    }
  }, [address, store, track]);
  useVisiblePolling(readWaiting, WAITING_INTERVAL, Boolean(address));

  const checkPendingTxs = useCallback(async () => {
    const confirm = (waiting: NameTransactions, tx: NameTx) => {
      untrack(waiting);
      applyTx(tx);
    };
    const giveUp = (tx: NameTransactions, lost: string | null = null) => {
      gone.current.add(tx.signature);
      untrack(tx);
      const what = describeTx(tx, t);
      const cap = { postProcess: 'capitalizeFirstChar' };
      showError(
        lost === null
          ? t('core:pending.dropped', { what, ...cap })
          : t('core:pending.lost', { what, name: lost, ...cap }),
        GONE_TOAST_MS
      );
    };
    const check = async (tx: NameTransactions) => {
      const age = Date.now() - tx.timestamp;
      if (tx.status === 'UNANSWERED') {
        const sent = await findSentTx(tx);
        if (sent?.blockHeight) confirm(tx, sent);
        else if (sent) track(sent);
        else if (age > LOOK_FOR_MS) giveUp(tx);
        return;
      }
      // Core takes it into a block within a day of its time, or never. The
      // node may be behind, and get that block while it is asked: so its
      // last block first, then the transaction.
      const expires = tx.timestamp + TX_EXPIRY_MS;
      const expired =
        Date.now() > expires &&
        (await lastBlockTime().catch(() => 0)) > expires;
      const response = await fetch(`/transactions/signature/${tx.signature}`);
      const data = await response.json();
      if (response.ok && data?.blockHeight) return confirm(tx, tx);
      // Another node may not have it yet: only its day running out is final.
      if (!response.ok && data?.error !== TRANSACTION_UNKNOWN)
        throw new Error(`Fetch failed for ${tx.signature}`);
      if (expired) return giveUp(tx);
      const obstacle = await obstacleTo(tx);
      if (obstacle?.kind === 'lost') return giveUp(tx, obstacle.name);
      const status = obstacle || age > HOLD_MS ? 'STUCK' : 'PENDING';
      const listed = store.get(pendingTxsAtom)[tx.type]?.[tx.signature];
      if (!listed || listed.status === status) return;
      track(tx, status);
      if (obstacle && tx.type === 'BUY_NAME')
        showError(
          t('core:pending.off_sale', {
            name: tx.name,
            price: formatQort(tx.amount),
            postProcess: 'capitalizeFirstChar',
          }),
          GONE_TOAST_MS
        );
    };
    await Promise.all(
      Object.values(store.get(pendingTxsAtom))
        .flatMap((txs) => Object.values(txs))
        .map((tx) =>
          check(tx).catch((err) =>
            console.error(`Failed to check tx ${tx.signature}`, err)
          )
        )
    );
  }, [store, track, untrack, applyTx, t]);

  // Only while something is pending and the tab is visible; the first check
  // comes 80 s after the first transaction, and a new transaction does not
  // restart the wait.
  useVisiblePolling(checkPendingTxs, TX_CHECK_INTERVAL, hasPending, {
    immediate: false,
  });

  const clearPendingTxs = useCallback(
    (category: TransactionCategory, fieldName: string, values: string[]) => {
      setPendingTxs((prev) => {
        const categoryTxs = prev[category as TransactionCategory];
        if (!categoryTxs) return prev;

        const filtered = Object.fromEntries(
          Object.entries(categoryTxs).filter(
            ([, tx]) => !values.includes(tx[fieldName as 'name'])
          )
        );

        const updated = {
          ...prev,
          [category]: filtered,
        };

        if (Object.keys(filtered).length === 0) {
          delete updated[category as TransactionCategory];
        }

        return updated;
      });
    },
    [setPendingTxs]
  );

  // The session's avatar answers live with the batched check in api/names.
  const getHasAvatar = useCallback((name: string) => knownAvatar(name), []);
  const setHasAvatar = useCallback(
    (name: string, hasAvatar: boolean) => rememberAvatar(name, hasAvatar),
    []
  );

  const value = useMemo(
    () => ({
      clearPendingTxs,
      getHasAvatar,
      setHasAvatar,
    }),
    [clearPendingTxs, getHasAvatar, setHasAvatar]
  );

  return (
    <PendingTxsContext.Provider value={value}>
      {children}
    </PendingTxsContext.Provider>
  );
};
