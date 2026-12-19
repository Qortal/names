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

const DAY = 86_400_000;
const HOUR = 3_600_000;
const MAX_DECIMALS = 8;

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

/** Digits and one point, at most 8 decimals; a comma counts as the point. */
export function sanitizeAmountInput(text: string): string {
  const cleaned = text.replace(/,/g, '.').replace(/[^0-9.]/g, '');
  const dot = cleaned.indexOf('.');
  if (dot < 0) return cleaned;
  const fraction = cleaned
    .slice(dot + 1)
    .replace(/\./g, '')
    .slice(0, MAX_DECIMALS);
  return `${cleaned.slice(0, dot)}.${fraction}`;
}

/** A typed amount as a number, or NaN when it isn't one. Empty is NaN too. */
export function parseAmount(text: string): number {
  const t = text.trim();
  if (!t || t === '.' || !/^\d*\.?\d*$/.test(t)) return NaN;
  return Number(t);
}

export type AuctionFormProblem =
  | TermsProblem
  | 'end_missing'
  | 'reserve_amount'
  | 'buy_now_amount';

/** The terms of a new auction from the form, opening now, or what's wrong with them. */
export function auctionFromForm(
  form: AuctionFormValues,
  now: number
): { terms: AuctionTerms } | { problem: AuctionFormProblem } {
  const end = fromLocalInput(form.end);
  const reserve = form.reserve.trim() ? parseAmount(form.reserve) : undefined;
  const buyNow = form.buyNow.trim() ? parseAmount(form.buyNow) : undefined;
  const extend = Number(form.extendMinutes);
  if (!Number.isFinite(end)) return { problem: 'end_missing' };
  if (reserve !== undefined && !(reserve > 0))
    return { problem: 'reserve_amount' };
  if (buyNow !== undefined && !(buyNow > 0))
    return { problem: 'buy_now_amount' };
  const terms: AuctionTerms = {
    v: 1,
    start: now,
    end,
    startingBid: roundQort(parseAmount(form.startingBid)),
    ...(reserve !== undefined && { reserve: roundQort(reserve) }),
    ...(buyNow !== undefined && { buyNow: roundQort(buyNow) }),
    extendMinutes: Number.isFinite(extend)
      ? Math.max(0, Math.min(60, Math.floor(extend)))
      : DEFAULT_EXTEND_MINUTES,
  };
  const problem = auctionTermsProblem(terms, now);
  return problem ? { problem } : { terms };
}
