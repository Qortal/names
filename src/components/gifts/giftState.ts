import type { GiftView } from '../../hooks/useGifts';

/** Where the gift stands: a key under `core:gift.in` or `core:gift.out`. */
export function giftStateKey({ status, payback }: GiftView): string {
  if (payback === 'due') return 'given_unpaid';
  if (payback === 'sent') return 'given_paid';
  // They may have paid: the name isn't the giver's any more.
  if (payback === 'unknown' && ['given', 'taken', 'gone'].includes(status))
    return 'unchecked';
  return status;
}
