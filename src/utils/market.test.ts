import { describe, expect, it } from 'vitest';
import type { NameAuction } from '../api/auctions';
import {
  ENDED_AUCTION_SHOWN_MS,
  filterAndSortMarket,
  marketItems,
  type MarketItem,
} from './market';

const OWNER = 'QSe11erAddressxxxxxxxxxxxxxxxxxxx';
const terms = {
  v: 1 as const,
  start: 1000,
  end: 2000,
  startingBid: 5,
  extendMinutes: 5,
};
const auction: NameAuction = {
  name: 'spare',
  uid: 'AUCxxxx1',
  owner: OWNER,
  terms,
  created: 1500,
};

describe('marketItems', () => {
  it('joins listings and auctions: an auction only while its seller holds the name, and a week after it ends', () => {
    const items = marketItems(
      [
        { name: 'spare', owner: OWNER, salePrice: '99.00000000' as never },
        { name: 'zed', owner: OWNER, salePrice: 3, registered: 7 },
        { name: 'free', owner: OWNER, salePrice: 0 },
      ],
      [
        {
          auction,
          state: { name: 'spare', owner: OWNER, forSale: true, price: 99 },
        },
        {
          auction: { ...auction, name: 'gone' },
          state: {
            name: 'gone',
            owner: 'QSomeoneElsexxxxxxxxxxxxxxxxxxx1',
            forSale: false,
            price: null,
          },
        },
      ],
      (name) => (name === 'zed' ? 1700 : 0),
      3000
    );
    expect(
      items.map((i) => [i.name, i.price, !!i.auction, i.listedAt])
    ).toEqual([
      ['spare', 99, true, 1500],
      ['zed', 3, false, 1700],
    ]);
    expect(items[1].registered).toBe(7);
    expect(
      marketItems(
        [],
        [
          {
            auction,
            state: { name: 'spare', owner: OWNER, forSale: false, price: null },
          },
        ],
        () => 0,
        terms.end + ENDED_AUCTION_SHOWN_MS + 1
      )
    ).toEqual([]);
  });
});

const item = (
  name: string,
  price: number | null,
  listedAt = 0,
  withAuction = false
): MarketItem => ({
  name,
  price,
  owner: OWNER,
  listedAt,
  auction: withAuction ? { ...auction, name } : null,
});

describe('filterAndSortMarket', () => {
  const items = [
    item('Bravo', 20, 300),
    item('alpha', 5, 100),
    item('charlie', null, 200, true),
    item('d', 50),
  ];
  const names = (list: MarketItem[]) => list.map((i) => i.name);

  it('sorts by newest listing, price both ways, name and length', () => {
    const q = { text: '', kind: 'all' as const };
    expect(names(filterAndSortMarket(items, { ...q, sort: 'newest' }))).toEqual(
      ['Bravo', 'charlie', 'alpha', 'd']
    );
    // An auction sorts by its starting bid (5), level with alpha, then by name.
    expect(
      names(filterAndSortMarket(items, { ...q, sort: 'price_low' }))
    ).toEqual(['alpha', 'charlie', 'Bravo', 'd']);
    expect(
      names(filterAndSortMarket(items, { ...q, sort: 'price_high' }))
    ).toEqual(['d', 'Bravo', 'alpha', 'charlie']);
    expect(names(filterAndSortMarket(items, { ...q, sort: 'name' }))).toEqual([
      'alpha',
      'Bravo',
      'charlie',
      'd',
    ]);
    expect(
      names(
        filterAndSortMarket([...items, item('🙂🙂', 1)], {
          ...q,
          sort: 'shortest',
        })
      )
    ).toEqual(['d', '🙂🙂', 'alpha', 'Bravo', 'charlie']);
  });

  it('filters by text, ignoring case, and by kind', () => {
    expect(
      names(
        filterAndSortMarket(items, { text: ' BR ', kind: 'all', sort: 'name' })
      )
    ).toEqual(['Bravo']);
    expect(
      names(
        filterAndSortMarket(items, { text: '', kind: 'auction', sort: 'name' })
      )
    ).toEqual(['charlie']);
    expect(
      names(
        filterAndSortMarket(items, { text: '', kind: 'price', sort: 'name' })
      )
    ).toEqual(['alpha', 'Bravo', 'd']);
  });
});
