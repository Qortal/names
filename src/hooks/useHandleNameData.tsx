import { useAtomValue, useSetAtom } from 'jotai';
import {
  balanceAtom,
  forSaleAtom,
  forSaleStatusAtom,
  namesAtom,
  namesStatusAtom,
  namesVersionAtom,
  primaryNameAtom,
} from '../state/global/names';
import { useCallback, useEffect, useMemo, useRef } from 'react';
import { useGlobal } from 'qapp-core';
import {
  fetchAccountNames,
  fetchNamesForSale,
  fetchPrimaryName,
} from '../api/names';
import { balanceOf } from '../api/signedSale';
import { fromAtomic } from '../utils/sellNameTx';
import { usePendingTxs } from './useHandlePendingTxs';
import { useVisiblePolling } from './useVisiblePolling';

export const FOR_SALE_REFRESH_MS = 120_000;
/** The first wait after a balance the node couldn't give. */
const BALANCE_RETRY_MS = 15_000;

export const useHandleNameData = () => {
  const setNamesForSale = useSetAtom(forSaleAtom);
  const setForSaleStatus = useSetAtom(forSaleStatusAtom);
  const setNames = useSetAtom(namesAtom);
  const setNamesStatus = useSetAtom(namesStatusAtom);
  const setPrimaryName = useSetAtom(primaryNameAtom);
  const setBalance = useSetAtom(balanceAtom);
  const address = useGlobal().auth.address;
  const { clearPendingTxs } = usePendingTxs();
  const namesVersion = useAtomValue(namesVersionAtom);
  const forSaleLoadedRef = useRef(false);
  const latestRead = useRef(0);

  const getNamesForSale = useCallback(async () => {
    const firstLoad = !forSaleLoadedRef.current;
    if (firstLoad) setForSaleStatus('loading');
    try {
      // The first load shows each page as it arrives; a refresh swaps the
      // whole list in at the end, so the market never shrinks and regrows.
      const rows = await fetchNamesForSale({
        onPage: firstLoad
          ? (rowsSoFar) => setNamesForSale(rowsSoFar)
          : undefined,
      });
      setNamesForSale(rows);
      forSaleLoadedRef.current = true;
      setForSaleStatus('ready');
    } catch (error) {
      if (!forSaleLoadedRef.current) setForSaleStatus('error');
      // The poller logs it and waits longer before the next try.
      throw error;
    }
  }, [setNamesForSale, setForSaleStatus]);

  /**
   * The account's names and its primary one, as the node has them now. What
   * the node can't say keeps its last value; the first read shows an error.
   */
  const getMyNames = useCallback(async () => {
    if (!address) return;
    const read = ++latestRead.current;
    setNamesStatus((status) => (status === 'ready' ? 'ready' : 'loading'));
    const [names, primaryName] = await Promise.allSettled([
      fetchAccountNames(address),
      fetchPrimaryName(address),
    ]);
    // A later read has newer answers.
    if (read !== latestRead.current) return;
    if (primaryName.status === 'fulfilled') setPrimaryName(primaryName.value);
    if (names.status === 'fulfilled') {
      clearPendingTxs(
        'REGISTER_NAME',
        'name',
        names.value.map((item) => item.name)
      );
      setNames(names.value);
      setNamesStatus('ready');
    } else {
      setNamesStatus((status) => (status === 'ready' ? 'ready' : 'error'));
    }
    const failed = [names, primaryName].find(
      (answer) => answer.status === 'rejected'
    );
    if (failed) throw (failed as PromiseRejectedResult).reason;
  }, [address, setNames, setNamesStatus, setPrimaryName, clearPendingTxs]);

  // A failed read keeps the last value: it doesn't make the account empty.
  const getBalance = useCallback(async () => {
    if (!address) return;
    const value = fromAtomic(await balanceOf(address));
    setBalance({ address, value });
  }, [address, setBalance]);

  // The market loads at once, then refreshes every 2 minutes while the tab
  // is visible. So do the account's names, which others can buy meanwhile;
  // they are also read again once a block has one of its transactions.
  useVisiblePolling(getNamesForSale, FOR_SALE_REFRESH_MS);
  useVisiblePolling(getMyNames, FOR_SALE_REFRESH_MS, Boolean(address), {
    immediate: false,
  });
  useEffect(() => {
    getMyNames().catch(console.error);
  }, [getMyNames, namesVersion]);
  useVisiblePolling(getBalance, FOR_SALE_REFRESH_MS, Boolean(address), {
    retryMs: BALANCE_RETRY_MS,
    resetKey: `${address} ${namesVersion}`,
  });

  return useMemo(
    () => ({
      // A failed reload shows through the list's status; nothing to throw.
      reloadNamesForSale: () => getNamesForSale().catch(() => {}),
      reloadMyNames: () => getMyNames().catch(() => {}),
    }),
    [getNamesForSale, getMyNames]
  );
};
