import { useSetAtom } from 'jotai';
import {
  forSaleAtom,
  forSaleStatusAtom,
  namesAtom,
  namesStatusAtom,
  primaryNameAtom,
} from '../state/global/names';
import { useCallback, useEffect, useMemo, useRef } from 'react';
import { useGlobal } from 'qapp-core';
import {
  fetchAccountNames,
  fetchNamesForSale,
  fetchPrimaryName,
} from '../api/names';
import { usePendingTxs } from './useHandlePendingTxs';
import { useVisiblePolling } from './useVisiblePolling';

export const FOR_SALE_REFRESH_MS = 120_000;

export const useHandleNameData = () => {
  const setNamesForSale = useSetAtom(forSaleAtom);
  const setForSaleStatus = useSetAtom(forSaleStatusAtom);
  const setNames = useSetAtom(namesAtom);
  const setNamesStatus = useSetAtom(namesStatusAtom);
  const setPrimaryName = useSetAtom(primaryNameAtom);
  const address = useGlobal().auth.address;
  const { clearPendingTxs } = usePendingTxs();
  const forSaleLoadedRef = useRef(false);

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

  const getMyNames = useCallback(async () => {
    if (!address) return;
    setNamesStatus((status) => (status === 'ready' ? 'ready' : 'loading'));
    try {
      const res = await fetchAccountNames(address);
      clearPendingTxs(
        'REGISTER_NAME',
        'name',
        res.map((item) => item.name)
      );
      setNames(res);
      setNamesStatus('ready');
    } catch (error) {
      console.error(error);
      setNamesStatus((status) => (status === 'ready' ? 'ready' : 'error'));
    }
  }, [address, setNames, setNamesStatus, clearPendingTxs]);

  const getPrimaryName = useCallback(async () => {
    if (!address) return;
    try {
      setPrimaryName(await fetchPrimaryName(address));
    } catch (error) {
      // The last one stays: that the account has none would be a guess.
      console.error(error);
    }
  }, [address, setPrimaryName]);

  // The market loads at once, then refreshes every 2 minutes while the tab
  // is visible.
  useVisiblePolling(getNamesForSale, FOR_SALE_REFRESH_MS);

  useEffect(() => {
    getMyNames();
    getPrimaryName();
  }, [getMyNames, getPrimaryName]);

  return useMemo(
    () => ({
      // A failed reload shows through the list's status; nothing to throw.
      reloadNamesForSale: () => getNamesForSale().catch(() => {}),
      reloadMyNames: getMyNames,
    }),
    [getNamesForSale, getMyNames]
  );
};
