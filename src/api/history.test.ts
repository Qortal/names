import { describe, expect, it } from 'vitest';
import { GIVER, makeGift, NOW, OTHER, TAKER } from '../test/giftFixtures';
import { fetchCallsFor, mockFetchRoute } from '../test/setup';
import { base58Encode } from '../utils/base58';
import {
  fetchNameEvents,
  hasNameTrades,
  HISTORY_PAGE,
  isGiftEvent,
  toNameEvent,
  type NameEvent,
} from './history';

const ME = GIVER;

const tx = (fields: Record<string, unknown>) => ({
  signature: 'sig',
  timestamp: NOW,
  creatorAddress: ME,
  ...fields,
});

describe('name history events', () => {
  it('reads each kind of name transaction', () => {
    expect(
      toNameEvent(tx({ type: 'REGISTER_NAME', name: 'alpha' }), ME)
    ).toEqual({
      kind: 'registered',
      signature: 'sig',
      timestamp: NOW,
      name: 'alpha',
    });
    expect(
      toNameEvent(
        tx({ type: 'UPDATE_NAME', name: 'alpha', newName: 'beta' }),
        ME
      )
    ).toMatchObject({ kind: 'renamed', name: 'alpha', newName: 'beta' });
    expect(
      toNameEvent(
        tx({ type: 'UPDATE_NAME', name: 'alpha', newName: '', newData: 'x' }),
        ME
      )
    ).toMatchObject({ kind: 'updated', name: 'alpha' });
    expect(
      toNameEvent(
        tx({ type: 'SELL_NAME', name: 'alpha', amount: '2.50000000' }),
        ME
      )
    ).toMatchObject({ kind: 'listed', price: 2.5 });
    expect(
      toNameEvent(tx({ type: 'CANCEL_SELL_NAME', name: 'alpha' }), ME)
    ).toMatchObject({ kind: 'unlisted', name: 'alpha' });
  });

  it('tells a name bought from a name sold', () => {
    const purchase = {
      type: 'BUY_NAME',
      name: 'alpha',
      amount: '1.00000000',
      creatorAddress: TAKER,
      seller: ME,
    };
    expect(toNameEvent(tx(purchase), ME)).toMatchObject({
      kind: 'sold',
      price: 1,
      party: TAKER,
    });
    expect(toNameEvent(tx(purchase), TAKER)).toMatchObject({
      kind: 'bought',
      price: 1,
      party: ME,
    });
    expect(toNameEvent(tx(purchase), OTHER)).toBeNull();
  });

  it('skips what it cannot read', () => {
    expect(toNameEvent(tx({ type: 'PAYMENT', name: 'alpha' }), ME)).toBeNull();
    expect(toNameEvent(tx({ type: 'REGISTER_NAME' }), ME)).toBeNull();
    expect(
      toNameEvent(tx({ type: 'SELL_NAME', name: 'alpha', amount: 'x' }), ME)
    ).toBeNull();
  });
});

describe('reading the history from Core', () => {
  it('asks for one page of the filter’s transactions, newest first', async () => {
    mockFetchRoute('/transactions/search', (url) =>
      url.searchParams.get('offset') === '0'
        ? Array.from({ length: HISTORY_PAGE }, (_, i) =>
            tx({ type: 'REGISTER_NAME', name: `n${i}`, signature: `s${i}` })
          )
        : [tx({ type: 'REGISTER_NAME', name: 'last' })]
    );
    const first = await fetchNameEvents(ME, 'all', 0);
    expect(first.events).toHaveLength(HISTORY_PAGE);
    expect(first.more).toBe(true);
    const second = await fetchNameEvents(ME, 'sales', 1);
    expect(second.more).toBe(false);

    const [all, sales] = fetchCallsFor('/transactions/search').map(
      (path) => new URL(path, 'http://localhost').searchParams
    );
    expect(all.getAll('txType')).toEqual([
      'REGISTER_NAME',
      'UPDATE_NAME',
      'SELL_NAME',
      'CANCEL_SELL_NAME',
      'BUY_NAME',
    ]);
    expect(all.get('address')).toBe(ME);
    expect(all.get('confirmationStatus')).toBe('CONFIRMED');
    expect(all.get('reverse')).toBe('true');
    expect(all.get('limit')).toBe(String(HISTORY_PAGE));
    expect(sales.getAll('txType')).toEqual([
      'SELL_NAME',
      'CANCEL_SELL_NAME',
      'BUY_NAME',
    ]);
    expect(sales.get('offset')).toBe(String(HISTORY_PAGE));
  });

  it('fails when the node does', async () => {
    mockFetchRoute(
      '/transactions/search',
      () => new Response('oops', { status: 500 })
    );
    await expect(fetchNameEvents(ME, 'names', 0)).rejects.toThrow();
  });

  it('knows from one purchase whether the account ever traded a name', async () => {
    mockFetchRoute('/transactions/search', (url) =>
      url.searchParams.get('address') === ME
        ? [tx({ type: 'BUY_NAME', name: 'alpha', amount: '1' })]
        : []
    );
    expect(await hasNameTrades(ME)).toBe(true);
    expect(await hasNameTrades(OTHER)).toBe(false);
    const asked = new URL(
      fetchCallsFor('/transactions/search')[0],
      'http://localhost'
    ).searchParams;
    expect(asked.getAll('txType')).toEqual(['BUY_NAME']);
    expect(asked.get('limit')).toBe('1');
  });
});

describe("a gift's own transactions", () => {
  // Giver gives "spare" to Taker for 2.5 QORT.
  const gift = makeGift('spare', 2.5);
  const event = (fields: Partial<NameEvent>): NameEvent => ({
    kind: 'sold',
    signature: 'buy',
    timestamp: NOW + 60_000,
    name: 'spare',
    price: 2.5,
    party: TAKER,
    ...fields,
  });

  it('are the signed sale and the recipient’s purchase at its price', () => {
    const sale = event({
      kind: 'listed',
      signature: base58Encode(gift.tx.signature!),
      party: undefined,
    });
    expect(isGiftEvent(sale, [gift], GIVER)).toBe(true);
    expect(isGiftEvent(event({}), [gift], GIVER)).toBe(true);
    expect(
      isGiftEvent(event({ kind: 'bought', party: GIVER }), [gift], TAKER)
    ).toBe(true);
  });

  it('are not any other sale of the name', () => {
    expect(isGiftEvent(event({ kind: 'listed' }), [gift], GIVER)).toBe(false);
    expect(isGiftEvent(event({ party: OTHER }), [gift], GIVER)).toBe(false);
    expect(isGiftEvent(event({ price: 3 }), [gift], GIVER)).toBe(false);
    expect(isGiftEvent(event({ timestamp: NOW - 1 }), [gift], GIVER)).toBe(
      false
    );
    expect(isGiftEvent(event({ name: 'other' }), [gift], GIVER)).toBe(false);
    expect(isGiftEvent(event({}), [], GIVER)).toBe(false);
  });
});
