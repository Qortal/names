import { toAtomic } from './sellNameTx';
import { readTypedAmount, type TypedAmount } from './typedAmount';

/*
 * Hub up to 3.1 cuts a name's price off instead of rounding it when it turns
 * QORT into Core's units: 8.2 becomes 8.19999999. Core takes a purchase only
 * at exactly the price on sale, so nobody can buy a name at such a price, and
 * one put on sale at it is listed a unit lower. Until everyone's Hub rounds,
 * Names neither takes nor suggests these prices.
 */

const UNITS = 1e8;
const MAX_DECIMALS = 8;
/** Far more steps than any price needs. */
const MAX_STEPS = 1_000;

/** Whether Hub passes a price on as it is. */
export function hubKeepsPrice(price: number): boolean {
  return Math.trunc(price * UNITS) === Math.round(price * UNITS);
}

/** The first price from `price` up that Hub keeps, to the cent or finer. */
export function nextKeptPrice(price: number): number {
  if (hubKeepsPrice(price)) return price;
  let decimals = 2;
  while (decimals < MAX_DECIMALS && Number(price.toFixed(decimals)) !== price)
    decimals++;
  // Counted in Core's units: added to a price in the millions, a step this
  // small can get lost, and the next price would be the same one again.
  const units = Math.round(price * UNITS);
  const step = 10 ** (MAX_DECIMALS - decimals);
  for (let steps = 1; steps <= MAX_STEPS; steps++) {
    const next = (units + steps * step) / UNITS;
    if (next > price && hubKeepsPrice(next)) return next;
  }
  return Math.ceil(price);
}

/** What Hub puts a name on sale at when it is told `price`. */
export function priceHubLists(price: number): number {
  return Math.trunc(price * UNITS) / UNITS;
}

/** Whether a listing is what Hub makes of a sale at `price`: that, or cut off. */
export function isPriceAsHubLists(listed: number, price: number): boolean {
  const units = toAtomic(listed);
  return units === toAtomic(price) || units === toAtomic(priceHubLists(price));
}

/** What the text in a price field says; `near`: a price to take instead. */
export type TypedPrice =
  | TypedAmount
  | { kind: 'hub_cuts'; value: number; near: number };

/** Reads a price people will pay for a name in Hub. */
export function readTypedPrice(text: string): TypedPrice {
  const typed = readTypedAmount(text);
  return typed.kind === 'amount' && !hubKeepsPrice(typed.value)
    ? {
        kind: 'hub_cuts',
        value: typed.value,
        near: nextKeptPrice(typed.value),
      }
    : typed;
}

/** A typed price as a number; null when there is none a name can be sold at. */
export function priceOf(text: string): number | null {
  const typed = readTypedPrice(text);
  return typed.kind === 'amount' ? typed.value : null;
}
