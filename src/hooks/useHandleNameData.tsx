import { useSetAtom } from 'jotai';
import {
  forSaleAtom,
  forSaleStatusAtom,
  namesAtom,
  namesStatusAtom,
} from '../state/global/names';
import { useCallback, useEffect, useRef } from 'react';
import { useGlobal } from 'qapp-core';
import { fetchAccountNames, fetchNamesForSale } from '../api/names';
import { usePendingTxs } from './useHandlePendingTxs';
import { useFetchNames } from './useFetchNames';

export const FOR_SALE_REFRESH_MS = 120_000;

export const useHandleNameData = () => {
  const setNamesForSale = useSetAtom(forSaleAtom);
  const setForSaleStatus = useSetAtom(forSaleStatusAtom);
  const setNames = useSetAtom(namesAtom);
  const setNamesStatus = useSetAtom(namesStatusAtom);
  const address = useGlobal().auth.address;
  const { clearPendingTxs } = usePendingTxs();
  const { fetchPrimaryName } = useFetchNames();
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
      console.error(error);
      if (!forSaleLoadedRef.current) setForSaleStatus('error');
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
      fetchPrimaryName(address);
    } catch (error) {
      console.error(error);
    }
  }, [address, fetchPrimaryName]);

  // Initial fetch + interval
  useEffect(() => {
    getNamesForSale();
    const interval = setInterval(getNamesForSale, FOR_SALE_REFRESH_MS);
    return () => clearInterval(interval);
  }, [getNamesForSale]);

  useEffect(() => {
    getMyNames();
    getPrimaryName();
  }, [getMyNames, getPrimaryName]);

  return null;
};
