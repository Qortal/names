// PendingTxsProvider.tsx
import { ReactNode, useCallback, useMemo } from 'react';
import { useAtom } from 'jotai';
import { pendingTxsAtom, TransactionCategory } from '../global/names';
import { PendingTxsContext } from '../../hooks/useHandlePendingTxs';
import { knownAvatar, rememberAvatar } from '../../api/names';
import { useVisiblePolling } from '../../hooks/useVisiblePolling';

export const TX_CHECK_INTERVAL = 80_000;

export const PendingTxsProvider = ({ children }: { children: ReactNode }) => {
  const [pendingTxs, setPendingTxs] = useAtom(pendingTxsAtom);
  const hasPending = Object.values(pendingTxs).some(
    (txs) => txs && Object.keys(txs).length > 0
  );

  const checkPendingTxs = useCallback(async () => {
    const checks: Promise<void>[] = [];
    for (const [category, txs] of Object.entries(pendingTxs)) {
      if (!txs) continue;
      for (const [signature, tx] of Object.entries(txs)) {
        checks.push(
          (async () => {
            try {
              const response = await fetch(
                `/transactions/signature/${signature}`
              );
              if (!response.ok) {
                throw new Error(`Fetch failed for ${signature}`);
              }
              const data = await response.json();
              if (!data?.blockHeight) return;
              setPendingTxs((prev) => {
                const newCategory = {
                  ...prev[category as TransactionCategory],
                };
                delete newCategory[signature];
                const updated = { ...prev, [category]: newCategory };
                if (Object.keys(newCategory).length === 0) {
                  delete updated[category as TransactionCategory];
                }
                return updated;
              });
              tx.callback?.();
            } catch (err) {
              console.error(`Failed to check tx ${signature}`, err);
            }
          })()
        );
      }
    }
    await Promise.all(checks);
  }, [pendingTxs, setPendingTxs]);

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
