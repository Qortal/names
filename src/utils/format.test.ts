import { describe, expect, it } from 'vitest';
import {
  formatDate,
  formatQort,
  formatQortPlain,
  formatTimeLeft,
  shortAddress,
} from './format';
import { amountOf } from './typedAmount';

describe('formatQort', () => {
  it('keeps up to 8 decimals and drops trailing zeros', () => {
    expect(formatQort(12.5)).toBe((12.5).toLocaleString());
    expect(formatQort('0.00000001')).toBe(
      (0.00000001).toLocaleString(undefined, { maximumFractionDigits: 8 })
    );
    expect(formatQort(100)).toBe((100).toLocaleString());
  });

  it('shows a dash for a missing or invalid amount', () => {
    expect(formatQort(null)).toBe('–');
    expect(formatQort(undefined)).toBe('–');
    expect(formatQort('abc')).toBe('–');
  });
});

describe('formatQortPlain', () => {
  it('writes an amount as it can be typed back', () => {
    expect(formatQortPlain(1000)).toBe('1000');
    expect(amountOf(formatQortPlain(12345.5))).toBe(12345.5);
  });
});

describe('shortAddress', () => {
  it('keeps the start and the end of an address', () => {
    expect(shortAddress('QXiHHZprervqeo5wv7cf1cHnD4MUU1onrq')).toBe(
      'QXiHHZp…U1onrq'
    );
    expect(shortAddress('Qshort')).toBe('Qshort');
    expect(shortAddress('')).toBe('');
  });
});

describe('formatDate', () => {
  it('returns nothing without a timestamp', () => {
    expect(formatDate(undefined)).toBe('');
    expect(formatDate(0)).toBe('');
  });

  it('formats a timestamp as a date', () => {
    const when = Date.UTC(2026, 11, 18, 12);
    expect(formatDate(when)).toBe(
      new Date(when).toLocaleDateString(undefined, {
        year: 'numeric',
        month: 'short',
        day: 'numeric',
      })
    );
  });
});

describe('formatTimeLeft', () => {
  it('says how far off a moment is in its largest whole unit', () => {
    expect(formatTimeLeft(2 * 86_400_000 + 4 * 3_600_000, 'en')).toBe(
      'in 2 days'
    );
    expect(formatTimeLeft(3 * 3_600_000 + 12 * 60_000, 'en')).toBe(
      'in 3 hours'
    );
    expect(formatTimeLeft(45 * 60_000, 'en')).toBe('in 45 minutes');
    expect(formatTimeLeft(-5, 'en')).toBe('in 0 seconds');
    expect(formatTimeLeft(86_400_000, 'de')).toBe('in 1 Tag');
  });

  it('falls back to English for a language Intl does not know', () => {
    expect(formatTimeLeft(60_000, 'not a language!')).toBe('in 1 minute');
  });
});
