import { afterEach, describe, expect, it } from 'vitest';
import i18n from '../i18n/i18n';
import { groupSign, readTypedAmount } from './typedAmount';

/** `group`: the sign this device puts between thousands. */
const read = (text: string, group = ',') => readTypedAmount(text, [group]);

describe('an amount as people type it', () => {
  it.each([
    ['5', 5],
    ['2.5', 2.5],
    ['1,5', 1.5],
    ['1,50', 1.5],
    [' 12 ', 12],
    ['5.', 5],
    ['.5', 0.5],
    [',5', 0.5],
    ['1000', 1000],
    // No thousands: they start with a zero, or have more digits before it.
    ['0,125', 0.125],
    ['1234,567', 1234.567],
    // Four digits after it, so it's the decimal sign.
    ['1,1250', 1.125],
    ['0.12345678', 0.12345678],
  ])('reads %s as %s', (text, value) => {
    expect(read(text)).toEqual({ kind: 'amount', value });
  });

  it.each([
    ['1,000', '1000', '1'],
    ['2,500', '2500', '2,5'],
    ['10,000', '10000', '10'],
    ['1,125', '1125', '1,1250'],
    ['168,000', '168000', '168'],
  ])('asks what %s means: %s or %s', (text, whole, decimal) => {
    expect(read(text)).toEqual({ kind: 'two_ways', whole, decimal });
    // What it suggests can be typed.
    expect(read(whole)).toEqual({ kind: 'amount', value: Number(whole) });
    expect(read(decimal)).toEqual({
      kind: 'amount',
      value: Number(decimal.replace(',', '.')),
    });
  });

  it('takes a point before three digits as thousands only where the device writes them so', () => {
    expect(read('1.000')).toEqual({ kind: 'amount', value: 1 });
    expect(read('1.125')).toEqual({ kind: 'amount', value: 1.125 });
    expect(read('1.000', '.')).toEqual({
      kind: 'two_ways',
      whole: '1000',
      decimal: '1',
    });
    expect(read('1.125', '.')).toEqual({
      kind: 'two_ways',
      whole: '1125',
      decimal: '1.1250',
    });
    // The comma can mean both to everyone.
    expect(read('1,000', '.').kind).toBe('two_ways');
  });

  it.each(['1,000.50', '1.000,50', '1,000,000', '1.2.3', '1 000', '1’000'])(
    'does not guess what %s means',
    (text) => expect(read(text)).toEqual({ kind: 'unreadable' })
  );

  it.each(['abc', '-5', '0', '0,00', '1e5', '1.123456789', '.', '10000000000'])(
    'refuses %s',
    (text) => expect(read(text)).toEqual({ kind: 'invalid' })
  );

  describe('with Names in another language than the device', () => {
    afterEach(() => i18n.changeLanguage('en'));

    it.each(['de', 'es', 'it'])(
      'asks about a point before three digits in %s too',
      async (language) => {
        expect(groupSign()).toBe(',');
        await i18n.changeLanguage(language);
        expect(readTypedAmount('1.000')).toEqual({
          kind: 'two_ways',
          whole: '1000',
          decimal: '1',
        });
        expect(readTypedAmount('1,000').kind).toBe('two_ways');
      }
    );

    it('still takes it as the decimal sign where neither writes it so', () =>
      expect(readTypedAmount('1.000')).toEqual({ kind: 'amount', value: 1 }));
  });

  it('is empty until something is typed', () => {
    expect(read('')).toEqual({ kind: 'empty' });
    expect(read('  ')).toEqual({ kind: 'empty' });
  });

  it('knows how a device writes thousands', () => {
    expect(groupSign('en')).toBe(',');
    expect(groupSign('de')).toBe('.');
  });
});
