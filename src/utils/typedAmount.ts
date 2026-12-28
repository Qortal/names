import i18n from 'i18next';

/** What the text in an amount field says. */
export type TypedAmount =
  | { kind: 'empty' }
  | { kind: 'amount'; value: number }
  /** "1,000" is a thousand or one: both, spelt so that they can mean only that. */
  | { kind: 'two_ways'; whole: string; decimal: string }
  /** Digits and signs that can't be read for certain, as in "1.000,50". */
  | { kind: 'unreadable' }
  | { kind: 'invalid' };

const ONE_SIGN_AT_MOST = /^(\d*)([.,]?)(\d*)$/;
const MAYBE_THOUSANDS = /^0*[1-9]\d{0,2}[.,]\d{3}$/;
const DIGITS_AND_SIGNS = /^[\d.,\s'’]*\d[\d.,\s'’]*$/;
const MAX_DECIMALS = 8;
/** Core takes only less than this, in QORT; Hub can turn more into less. */
const TOO_MUCH = 10_000_000_000;

/**
 * The sign between thousands ("" when there is none) in a language, or as
 * this device writes them.
 */
export function groupSign(locale?: string): string {
  try {
    return (
      new Intl.NumberFormat(locale)
        .formatToParts(1_234_567)
        .find((part) => part.type === 'group')?.value ?? ''
    );
  } catch {
    return '';
  }
}

/**
 * Reads an amount without guessing. A comma or a point is the decimal sign,
 * unless it could stand for thousands: a comma before exactly three digits
 * can for everyone ("1,000"), a point can where the device, and so Names
 * itself, writes thousands with it, or where the language Names is in does
 * ("1.000").
 */
export function readTypedAmount(
  text: string,
  groups: string[] = [groupSign(), groupSign(i18n.language)]
): TypedAmount {
  const typed = text.trim();
  if (!typed) return { kind: 'empty' };
  const match = ONE_SIGN_AT_MOST.exec(typed);
  if (!match)
    return { kind: DIGITS_AND_SIGNS.test(typed) ? 'unreadable' : 'invalid' };
  const [, whole, sign, fraction] = match;
  const decimals = fraction.replace(/0+$/, '');
  if (MAYBE_THOUSANDS.test(typed) && (sign === ',' || groups.includes(sign))) {
    const ones = whole.replace(/^0+/, '');
    return {
      kind: 'two_ways',
      whole: ones + fraction,
      // Three decimals would be asked about again: a zero more is clear.
      decimal: decimals
        ? `${ones}${sign}${decimals.length === 3 ? `${decimals}0` : decimals}`
        : ones,
    };
  }
  const value = Number(`${whole || '0'}.${decimals || '0'}`);
  return decimals.length <= MAX_DECIMALS && value > 0 && value < TOO_MUCH
    ? { kind: 'amount', value }
    : { kind: 'invalid' };
}

/** A typed amount as a number; null when there is none, or it isn't certain. */
export function amountOf(text: string): number | null {
  const read = readTypedAmount(text);
  return read.kind === 'amount' ? read.value : null;
}
