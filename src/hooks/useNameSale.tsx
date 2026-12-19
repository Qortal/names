import { useSetAtom } from 'jotai';
import { dismissToast, showError, showLoading, showSuccess } from 'qapp-core';
import { useTranslation } from 'react-i18next';
import {
  PrimarySellWarning,
  SellNameModal,
} from '../components/names/SellDialogs';
import { forSaleAtom, namesAtom, pendingTxsAtom } from '../state/global/names';
import { useModal } from './useModal';

/**
 * Selling a name, taking it off sale and buying one, shared by My names and
 * Names for sale so both run the same checks and send the same requests:
 * SELL_NAME {nameForSale, salePrice}, CANCEL_SELL_NAME {nameForSale} and
 * BUY_NAME {nameForSale}. Each result is kept as a pending transaction whose
 * callback updates the lists once a block confirms it. Each action resolves
 * to whether the transaction was sent; render `dialogs` once.
 */
export function useNameSale() {
  const { t } = useTranslation(['core']);
  const setNames = useSetAtom(namesAtom);
  const setNamesForSale = useSetAtom(forSaleAtom);
  const setPendingTxs = useSetAtom(pendingTxsAtom);
  const modalFunctions = useModal<{ name: string }>();
  const modalFunctionsSellName = useModal();

  const sell = async (
    name: string,
    primaryName: string,
    totalNames: number
  ): Promise<boolean> => {
    // Core refuses SELL_NAME for the primary name while the account owns others.
    if (name === primaryName && totalNames > 1) {
      showError(
        t('core:sell_name.responses.error1', {
          postProcess: 'capitalizeFirstChar',
        })
      );
      return false;
    }
    let loadId = null;
    try {
      if (name === primaryName) {
        await modalFunctions.show({ name });
      }
      const price = await modalFunctionsSellName.show(name);
      loadId = showLoading(
        t('core:sell_name.responses.loading', {
          postProcess: 'capitalizeFirstChar',
        })
      );
      if (typeof price !== 'string' && typeof price !== 'number')
        throw new Error(
          t('core:sell_name.responses.error3', {
            postProcess: 'capitalizeFirstChar',
          })
        );
      const res = await qortalRequest({
        action: 'SELL_NAME',
        nameForSale: name,
        salePrice: +price,
      });
      showSuccess(
        t('core:sell_name.responses.success', {
          postProcess: 'capitalizeFirstChar',
        })
      );
      setPendingTxs((prev) => {
        return {
          ...prev, // preserve existing categories
          ['SELL_NAME']: {
            ...(prev['SELL_NAME'] || {}), // preserve existing transactions in this category
            [res.signature]: {
              ...res,
              status: 'PENDING',
              callback: () => {
                setNamesForSale((prev) => {
                  return [
                    {
                      name: res.name,
                      salePrice: res.amount,
                    },
                    ...prev,
                  ];
                });
              },
            }, // add or overwrite this transaction
          },
        };
      });
      return true;
    } catch (error) {
      // A cancelled dialog rejects with no value: nothing went wrong.
      if (error === undefined) return false;
      if (error instanceof Error) {
        showError(error?.message);

        return false;
      }
      showError(
        t('core:sell_name.responses.error2', {
          postProcess: 'capitalizeFirstChar',
        })
      );
      console.log('error', error);
      return false;
    } finally {
      if (loadId) {
        dismissToast(loadId);
      }
    }
  };

  const cancel = async (name: string): Promise<boolean> => {
    const loadId = showLoading(
      t('core:cancel_name.responses.loading', {
        postProcess: 'capitalizeFirstChar',
      })
    );

    try {
      const res = await qortalRequest({
        action: 'CANCEL_SELL_NAME',
        nameForSale: name,
      });
      setPendingTxs((prev) => {
        return {
          ...prev, // preserve existing categories
          ['CANCEL_SELL_NAME']: {
            ...(prev['CANCEL_SELL_NAME'] || {}), // preserve existing transactions in this category
            [res.signature]: {
              ...res,
              status: 'PENDING',
              callback: () => {
                setNamesForSale((prev) =>
                  prev.filter((item) => item?.name !== res.name)
                );
              },
            },
          },
        };
      });
      showSuccess(
        t('core:cancel_name.responses.success', {
          postProcess: 'capitalizeFirstChar',
        })
      );
      return true;
    } catch (error) {
      if (error instanceof Error) {
        showError(error?.message);
        return false;
      }
      showError(
        t('core:cancel_name.responses.error', {
          postProcess: 'capitalizeFirstChar',
        })
      );
      return false;
    } finally {
      if (loadId) {
        dismissToast(loadId);
      }
    }
  };

  const buy = async (name: string): Promise<boolean> => {
    const loadId = showLoading(
      t('core:market.responses.loading', {
        postProcess: 'capitalizeFirstChar',
      })
    );

    try {
      const res = await qortalRequest({
        action: 'BUY_NAME',
        nameForSale: name,
      });
      showSuccess(
        t('core:market.responses.success', {
          postProcess: 'capitalizeFirstChar',
        })
      );
      setPendingTxs((prev) => {
        return {
          ...prev, // preserve existing categories
          ['BUY_NAME']: {
            ...(prev['BUY_NAME'] || {}), // preserve existing transactions in this category
            [res.signature]: {
              ...res,
              status: 'PENDING',
              callback: () => {
                setNamesForSale((prev) =>
                  prev.filter((item) => item?.name !== res.name)
                );
                setNames((prev) => [
                  ...prev,
                  {
                    name: res.name,
                    owner: res.creatorAddress,
                  },
                ]);
              },
            }, // add or overwrite this transaction
          },
        };
      });
      return true;
    } catch (error) {
      if (error instanceof Error) {
        showError(error?.message);
        return false;
      }
      showError(
        t('core:market.responses.error', {
          postProcess: 'capitalizeFirstChar',
        })
      );
      return false;
    } finally {
      dismissToast(loadId);
    }
  };

  const dialogs = (
    <>
      {modalFunctions?.isShow && (
        <PrimarySellWarning modalFunctions={modalFunctions} />
      )}
      {modalFunctionsSellName?.isShow && (
        <SellNameModal modalFunctionsSellName={modalFunctionsSellName} />
      )}
    </>
  );

  return { sell, cancel, buy, dialogs };
}
