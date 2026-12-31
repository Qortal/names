/**
 * The Sell dialog's auction form, as Q-Shop's: typed amounts and times in,
 * an auction's terms (utils/auctionRules.ts) or what's wrong with them out.
 * A new auction opens when it's published.
 */
import {
  auctionTermsProblem,
  DEFAULT_EXTEND_MINUTES,
  roundQort,
  type AuctionTerms,
  type TermsProblem,
} from './auctionRules';
import { priceOf } from './hubPrice';
import { amountOf } from './typedAmount';

const DAY = 86_400_000;
const HOUR = 3_600_000;

/** The amounts are as they were typed (utils/typedAmount.ts reads them). */
export interface AuctionFormValues {
  startingBid: string;
  /** `datetime-local` text, in this device's time zone. */
  end: string;
  /** Optional: '' for none. */
  reserve: string;
  buyNow: string;
  /** Minutes a late bid moves the end; '0' turns it off. */
  extendMinutes: string;
}

/** How the Sell dialog sells a name: at a price on chain, or by auction. */
export type SaleChoice =
  | { kind: 'price'; price: number }
  | { kind: 'auction'; terms: AuctionTerms };

const pad = (n: number) => String(n).padStart(2, '0');

/** A time as `datetime-local` text, in this device's time zone. */
export function toLocalInput(ms: number): string {
  const d = new Date(ms);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** `datetime-local` text as a time (NaN when it isn't one). */
export function fromLocalInput(text: string): number {
  return /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(text)
    ? new Date(text).getTime()
    : NaN;
}

/** The end `days` from now, to the next hour. */
export function endAfterDays(now: number, days: number): string {
  return toLocalInput(Math.ceil((now + days * DAY) / HOUR) * HOUR);
}

/** A new auction: it runs seven days, to the hour; late bids add five minutes. */
export function defaultAuctionValues(now: number): AuctionFormValues {
  return {
    startingBid: '',
    end: endAfterDays(now, 7),
    reserve: '',
    buyNow: '',
    extendMinutes: String(DEFAULT_EXTEND_MINUTES),
  };
}

export type AuctionFormProblem =
  | TermsProblem
  | 'end_missing'
  | 'starting_bid_amount'
  | 'reserve_amount'
  | 'buy_now_amount';

/** The terms of a new auction from the form, opening now, or what's wrong with them. */
export function auctionFromForm(
  form: AuctionFormValues,
  now: number
): { terms: AuctionTerms } | { problem: AuctionFormProblem } {
  const end = fromLocalInput(form.end);
  // null: something is typed that can't be used; its field says why.
  const startingBid = form.startingBid.trim() ? priceOf(form.startingBid) : NaN;
  const reserve = form.reserve.trim() ? amountOf(form.reserve) : undefined;
  const buyNow = form.buyNow.trim() ? priceOf(form.buyNow) : undefined;
  const extend = Number(form.extendMinutes);
  if (!Number.isFinite(end)) return { problem: 'end_missing' };
  if (startingBid === null) return { problem: 'starting_bid_amount' };
  if (reserve === null) return { problem: 'reserve_amount' };
  if (buyNow === null) return { problem: 'buy_now_amount' };
  const terms: AuctionTerms = {
    v: 1,
    start: now,
    end,
    startingBid: roundQort(startingBid),
    ...(reserve !== undefined && { reserve: roundQort(reserve) }),
    ...(buyNow !== undefined && { buyNow: roundQort(buyNow) }),
    extendMinutes: Number.isFinite(extend)
      ? Math.max(0, Math.min(60, Math.floor(extend)))
      : DEFAULT_EXTEND_MINUTES,
  };
  const problem = auctionTermsProblem(terms, now);
  return problem ? { problem } : { terms };
}
