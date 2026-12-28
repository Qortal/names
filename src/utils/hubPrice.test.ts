import { describe, expect, it } from 'vitest';
import { hubKeepsPrice, isPriceAsHubLists, nextKeptPrice } from './hubPrice';

describe('prices Hub passes on exactly', () => {
  it.each([1, 2.5, 0.01, 5.2, 12.5, 1000, 0.00000001, 999_999])(
    'keeps %s',
    (price) => expect(hubKeepsPrice(price)).toBe(true)
  );

  it.each([8.2, 5.1, 4.6, 1.15, 0.29, 2.01])('cuts %s off', (price) =>
    expect(hubKeepsPrice(price)).toBe(false)
  );

  it('finds the next price it keeps, to the cent', () => {
    expect(nextKeptPrice(5)).toBe(5);
    expect(nextKeptPrice(5.1)).toBe(5.11);
    for (let cents = 1; cents <= 200_000; cents++) {
      const price = cents / 100;
      const next = nextKeptPrice(price);
      if (
        !hubKeepsPrice(next) ||
        next < price ||
        next > price + 0.1 ||
        next !== Number(next.toFixed(2))
      )
        throw new Error(`${price} → ${next}`);
    }
  });

  it('stays at the decimals the price has', () => {
    const next = nextKeptPrice(0.00000029);
    expect(next).toBeGreaterThanOrEqual(0.00000029);
    expect(next).toBeLessThan(0.0000004);
    expect(hubKeepsPrice(next)).toBe(true);
  });

  // At these a number has no room left for the last unit: adding one more
  // gave the same number, for ever. Anybody can start an auction at them.
  it.each([40_000_000.00000001, 33_554_432.12345679, 45_035_996.98765433])(
    'finds one after %s',
    (price) => {
      const next = nextKeptPrice(price);
      expect(hubKeepsPrice(next)).toBe(true);
      expect(next).toBeGreaterThanOrEqual(price);
      expect(next).toBeLessThan(price + 0.000001);
    }
  );

  it('gives up on what is no number', () =>
    expect(nextKeptPrice(NaN)).toBeNaN());

  it('knows a listing Hub made at a price it cut off', () => {
    expect(isPriceAsHubLists(8.2, 8.2)).toBe(true);
    expect(isPriceAsHubLists(8.19999999, 8.2)).toBe(true);
    expect(isPriceAsHubLists(8.19999998, 8.2)).toBe(false);
    expect(isPriceAsHubLists(4.99999999, 5)).toBe(false);
  });
});
