import { useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { formatQort, formatQortPlain } from '../utils/format';
import type { TypedPrice } from '../utils/hubPrice';

/**
 * Says what's wrong with a typed amount or price, or null. `invalid` is the field's
 * own text for what isn't an amount it takes.
 */
export function useAmountProblem() {
  const { t } = useTranslation(['core']);
  return useCallback(
    (amount: TypedPrice, invalid?: string): string | null => {
      const cap = { postProcess: 'capitalizeFirstChar' };
      switch (amount.kind) {
        case 'two_ways':
          return t('core:amount.two_ways', {
            whole: amount.whole,
            decimal: amount.decimal,
            ...cap,
          });
        case 'unreadable':
          return t('core:amount.unreadable', cap);
        case 'hub_cuts':
          return t('core:amount.hub_cuts', {
            price: formatQort(amount.value),
            near: formatQortPlain(amount.near),
            ...cap,
          });
        case 'invalid':
          return invalid ?? t('core:sell_name.price_invalid', cap);
        default:
          return null;
      }
    },
    [t]
  );
}
