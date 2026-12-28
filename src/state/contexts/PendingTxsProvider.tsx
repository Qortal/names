// PendingTxsProvider.tsx
import { ReactNode, useCallback, useMemo } from 'react';
import { useAtom, useSetAtom } from 'jotai';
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
import { findSentTx } from '../../api/nameActions';
import { knownAvatar, rememberAvatar } from '../../api/names';
import { useVisiblePolling } from '../../hooks/useVisiblePolling';

export const TX_CHECK_INTERVAL = 80_000;
/**
 * How long the node is asked for a transaction nobody confirmed was sent.
 * Hub's approval closes after a minute, so by then it was sent or it wasn't.
 */
const LOOK_FOR_MS = 15 * 60_000;

export const PendingTxsProvider = ({ children }: { children: ReactNode }) => {
  const [pendingTxs, setPendingTxs] = useAtom(pendingTxsAtom);
  const track = useSetAtom(trackTxAtom);
  const untrack = useSetAtom(untrackTxAtom);
  const applyTx = useSetAtom(applyTxAtom);
  const hasPending = Object.values(pendingTxs).some(
    (txs) => txs && Object.keys(txs).length > 0
  );

  const checkPendingTxs = useCallback(async () => {
    const confirm = (waiting: NameTransactions, tx: NameTx) => {
      untrack(waiting);
      applyTx(tx);
    };
    const check = async (tx: NameTransactions) => {
      if (tx.status === 'UNANSWERED') {
        const sent = await findSentTx(tx);
        if (sent?.blockHeight) confirm(tx, sent);
        else if (sent) {
          untrack(tx);
          track(sent);
        } else if (Date.now() - tx.timestamp > LOOK_FOR_MS) untrack(tx);
        return;
      }
      const response = await fetch(`/transactions/signature/${tx.signature}`);
      if (!response.ok) throw new Error(`Fetch failed for ${tx.signature}`);
      const data = await response.json();
      if (data?.blockHeight) confirm(tx, tx);
    };
    await Promise.all(
      Object.values(pendingTxs)
        .flatMap((txs) => Object.values(txs))
        .map((tx) =>
          check(tx).catch((err) =>
            console.error(`Failed to check tx ${tx.signature}`, err)
          )
        )
    );
  }, [pendingTxs, track, untrack, applyTx]);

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
