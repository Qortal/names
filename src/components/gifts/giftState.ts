import { isPaidBack } from '../../api/gifts';
import type { GiftView } from '../../hooks/useGifts';

/** Whether the giver sent the price back, as far as this app knows. */
export function giftPaidBack(view: GiftView): boolean {
  return view.payback !== null || isPaidBack(view.gift);
}

/** Where the gift stands: a key under `core:gift.in` or `core:gift.out`. */
export function giftStateKey(view: GiftView, incoming: boolean): string {
  if (incoming || view.status !== 'given') return view.status;
  if (giftPaidBack(view)) return 'given_paid';
  return view.purchase ? 'given_unpaid' : 'given';
}
