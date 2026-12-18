import { describe, expect, it } from 'vitest';
import { formatDate, formatQort, shortAddress } from './format';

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
