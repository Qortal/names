import { useAtomValue, useSetAtom } from 'jotai';
import {
  dismissToast,
  showError,
  showLoading,
  showSuccess,
  useGlobal,
} from 'qapp-core';
import { useTranslation } from 'react-i18next';
import { startAuction } from '../api/auctions';
import {
  PrimarySellWarning,
  SellNameModal,
} from '../components/names/SellDialogs';
import { auctionsVersionAtom, comingNamesAtom } from '../state/global/names';
import type { SaleChoice } from '../utils/auctionForm';
import { useModal } from './useModal';
import { useNameAction } from './useNameAction';

/**
 * Selling a name, taking it off sale and buying one, shared by My names and
 * Names for sale so both run the same checks and send the same requests:
 * SELL_NAME {nameForSale, salePrice}, CANCEL_SELL_NAME {nameForSale} and
 * BUY_NAME {nameForSale} (hooks/useNameAction). Selling can also start an
 * auction instead (api/auctions.ts), with the same guards. Each action
 * resolves to whether it was sent; render `dialogs` once.
 */
export function useNameSale() {
  const { t } = useTranslation(['core']);
  const { auth } = useGlobal();
  const send = useNameAction();
  const bumpAuctions = useSetAtom(auctionsVersionAtom);
  const coming = useAtomValue(comingNamesAtom);
  const modalFunctions = useModal<{ name: string }>();
  const modalFunctionsSellName = useModal<string, SaleChoice>();

  /** Publishes the auction's listing under the name; Hub asks first. */
  const sendAuction = async (
    name: string,
    choice: Extract<SaleChoice, { kind: 'auction' }>
  ): Promise<boolean> => {
    const owner = auth?.address;
    if (!owner) return false;
    const loadId = showLoading(
      t('core:auction.responses.starting', {
        postProcess: 'capitalizeFirstChar',
      })
    );
    try {
      const outcome = await startAuction({ name, owner, terms: choice.terms });
      if (outcome.kind === 'sent') {
        bumpAuctions((n) => n + 1);
        showSuccess(
          t('core:auction.responses.started', {
            name,
            postProcess: 'capitalizeFirstChar',
          })
        );
        return true;
      }
      if (outcome.kind === 'failed')
        showError(
          t('core:auction.responses.start_failed', {
            reason: outcome.message ? `: ${outcome.message}` : '',
            postProcess: 'capitalizeFirstChar',
          })
        );
      return false;
    } finally {
      dismissToast(loadId);
    }
  };

  // Core refuses SELL_NAME for the primary name while the account owns others,
  // the ones on their way included once a block has them.
  const primaryRefused = (
    name: string,
    primaryName: string,
    totalNames: number
  ): boolean => {
    if (name !== primaryName || totalNames + coming <= 1) return false;
    showError(
      t('core:sell_name.responses.error1', {
        postProcess: 'capitalizeFirstChar',
      })
    );
    return true;
  };

  const sell = async (
    name: string,
    primaryName: string,
    totalNames: number
  ): Promise<boolean> => {
    if (primaryRefused(name, primaryName, totalNames)) return false;
    let choice: SaleChoice | undefined;
    try {
      if (name === primaryName) await modalFunctions.show({ name });
      choice = await modalFunctionsSellName.show(name);
    } catch {
      // A cancelled dialog rejects: nothing went wrong.
      return false;
    }
    if (choice?.kind === 'auction') return sendAuction(name, choice);
    if (choice?.kind !== 'price' || !(choice.price > 0)) {
      showError(
        t('core:sell_name.responses.error3', {
          postProcess: 'capitalizeFirstChar',
        })
      );
      return false;
    }
    return send({
      action: 'SELL_NAME',
      nameForSale: name,
      salePrice: choice.price,
    });
  };

  /**
   * Lists the name at a set price, with no dialog: an auction's winning bid,
   * for its winner to buy. The primary-name rule still holds.
   */
  const listAt = async (
    name: string,
    price: number,
    primaryName: string,
    totalNames: number
  ): Promise<boolean> => {
    if (primaryRefused(name, primaryName, totalNames)) return false;
    return send({ action: 'SELL_NAME', nameForSale: name, salePrice: price });
  };

  const cancel = (name: string): Promise<boolean> =>
    send({ action: 'CANCEL_SELL_NAME', nameForSale: name });

  const buy = (name: string): Promise<boolean> =>
    send({ action: 'BUY_NAME', nameForSale: name });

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

  return { sell, listAt, cancel, buy, dialogs };
}
