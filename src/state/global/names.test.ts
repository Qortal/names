import { describe, expect, it } from 'vitest';
import { createStore } from 'jotai';
import {
  allSortedPendingTxsAtom,
  applyTxAtom,
  forSaleAtom,
  isNamePendingTx,
  namesAtom,
  pendingTxsAtom,
  primaryNameAtom,
  sortedPendingTxsByCategoryAtom,
  trackTxAtom,
  untrackTxAtom,
  type NameTransactions,
  type NameTx,
  type PendingTxsState,
} from './names';

function tx(
  type: NameTransactions['type'],
  name: string,
  timestamp: number,
  signature = `${type}-${name}`
): NameTransactions {
  return {
    type,
    name,
    timestamp,
    signature,
    status: 'PENDING',
  } as unknown as NameTransactions;
}

describe('pending name transactions', () => {
  const state: PendingTxsState = {
    REGISTER_NAME: { a: tx('REGISTER_NAME', 'alice', 10, 'a') },
    SELL_NAME: {
      b: tx('SELL_NAME', 'bob', 30, 'b'),
      c: tx('SELL_NAME', 'carol', 20, 'c'),
    },
  };

  it('finds a name in any category', () => {
    expect(isNamePendingTx('alice', state)).toBe(true);
    expect(isNamePendingTx('carol', state)).toBe(true);
    expect(isNamePendingTx('dave', state)).toBe(false);
    expect(isNamePendingTx('alice', {})).toBe(false);
  });

  it('sorts every pending transaction newest first', () => {
    const store = createStore();
    store.set(pendingTxsAtom, state);
    expect(store.get(allSortedPendingTxsAtom).map((t) => t.name)).toEqual([
      'bob',
      'carol',
      'alice',
    ]);
  });

  it('sorts one category newest first and returns [] for an empty one', () => {
    const store = createStore();
    store.set(pendingTxsAtom, state);
    expect(
      store.get(sortedPendingTxsByCategoryAtom('SELL_NAME')).map((t) => t.name)
    ).toEqual(['bob', 'carol']);
    expect(store.get(sortedPendingTxsByCategoryAtom('BUY_NAME'))).toEqual([]);
  });
});

describe('what a transaction changes once a block has it', () => {
  const ME = 'QTestAddress';
  const confirmed = (tx: object, store = createStore()) => {
    store.set(namesAtom, [{ name: 'alice', owner: ME }]);
    store.set(primaryNameAtom, 'alice');
    store.set(forSaleAtom, [
      { name: 'bob', salePrice: 5, owner: 'QBob' },
      { name: 'carol', salePrice: 7, owner: 'QCarol' },
    ]);
    store.set(applyTxAtom, { creatorAddress: ME, ...tx } as NameTx);
    return {
      names: store.get(namesAtom).map((item) => item.name),
      primary: store.get(primaryNameAtom),
      forSale: store
        .get(forSaleAtom)
        .map(({ name, salePrice }) => [name, salePrice]),
    };
  };
  const before = {
    names: ['alice'],
    primary: 'alice',
    forSale: [
      ['bob', 5],
      ['carol', 7],
    ],
  };

  it("a registration: the name is the account's, once", () => {
    const store = createStore();
    const tx = { type: 'REGISTER_NAME', name: 'dave' };
    expect(confirmed(tx, store)).toEqual({
      ...before,
      names: ['alice', 'dave'],
    });
    // The list may have been read again meanwhile, with the name in it.
    store.set(applyTxAtom, { creatorAddress: ME, ...tx } as NameTx);
    expect(store.get(namesAtom)).toHaveLength(2);
  });

  it('a rename: the new name takes its place, as the primary one too', () => {
    expect(
      confirmed({ type: 'UPDATE_NAME', name: 'alice', newName: 'alicia' })
    ).toEqual({ ...before, names: ['alicia'], primary: 'alicia' });
  });

  it('a sale: the name is for sale once, at the new price', () => {
    expect(
      confirmed({ type: 'SELL_NAME', name: 'carol', amount: '9.50000000' })
        .forSale
    ).toEqual([
      ['carol', 9.5],
      ['bob', 5],
    ]);
  });

  it('a sale taken back', () => {
    expect(
      confirmed({ type: 'CANCEL_SELL_NAME', name: 'carol' }).forSale
    ).toEqual([['bob', 5]]);
  });

  it("a purchase: off the market, and the account's", () => {
    expect(confirmed({ type: 'BUY_NAME', name: 'bob' })).toEqual({
      names: ['alice', 'bob'],
      primary: 'alice',
      forSale: [['carol', 7]],
    });
  });

  it('waits in the list until then', () => {
    const store = createStore();
    const sale = { type: 'SELL_NAME', name: 'bob', signature: 'b' } as NameTx;
    store.set(trackTxAtom, sale);
    store.set(trackTxAtom, { ...sale, signature: 'c' } as NameTx);
    expect(store.get(pendingTxsAtom).SELL_NAME).toMatchObject({
      b: { name: 'bob', status: 'PENDING' },
      c: { name: 'bob', status: 'PENDING' },
    });
    store.set(untrackTxAtom, sale);
    expect(Object.keys(store.get(pendingTxsAtom).SELL_NAME ?? {})).toEqual([
      'c',
    ]);
    store.set(untrackTxAtom, { ...sale, signature: 'c' });
    expect(store.get(pendingTxsAtom)).toEqual({});
  });
});
