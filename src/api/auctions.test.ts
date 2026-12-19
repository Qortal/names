import { beforeEach, describe, expect, it } from 'vitest';
import { fetchCallsFor, mockFetchRoute } from '../test/setup';
import {
  auctionFromRow,
  bidsFromRows,
  fetchNameAuctions,
  fetchNameBids,
  NAME_AUCTION_ID,
  resetAuctionCaches,
  type QdnRow,
} from './auctions';

const OWNER = 'QSe11erAddressxxxxxxxxxxxxxxxxxxx';
const description = `nameauc:AUCxxxx1;s:1000;e:2000;b:5;r:8;n:50;x:5;o:${OWNER}`;
const row: QdnRow = {
  name: 'spare',
  service: 'DOCUMENT',
  identifier: NAME_AUCTION_ID,
  created: 950,
  metadata: { title: 'Name auction', description },
};

beforeEach(() => resetAuctionCaches());

describe('auction listings', () => {
  it("read their terms from the listing's metadata", () => {
    expect(auctionFromRow(row)).toEqual({
      name: 'spare',
      uid: 'AUCxxxx1',
      owner: OWNER,
      created: 950,
      terms: {
        v: 1,
        start: 1000,
        end: 2000,
        startingBid: 5,
        reserve: 8,
        buyNow: 50,
        extendMinutes: 5,
      },
    });
  });

  it("aren't read from a longer identifier, an ended listing or bad terms", () => {
    expect(
      auctionFromRow({ ...row, identifier: `${NAME_AUCTION_ID}-2` })
    ).toBeNull();
    expect(
      auctionFromRow({
        ...row,
        metadata: { title: 'deleted', description: 'deleted' },
      })
    ).toBeNull();
    expect(
      auctionFromRow({
        ...row,
        metadata: {
          description: `nameauc:AUCxxxx1;s:2000;e:1000;b:5;x:5;o:${OWNER}`,
        },
      })
    ).toBeNull();
    expect(
      auctionFromRow({
        ...row,
        metadata: { description: description.replace('n:50', 'n:4') },
      })
    ).toBeNull();
    expect(
      auctionFromRow({
        ...row,
        metadata: { description: description.replace(OWNER, 'nobody') },
      })
    ).toBeNull();
  });

  it('are searched with their terms, each name once', async () => {
    mockFetchRoute('/arbitrary/resources/search', [
      row,
      { ...row, created: 900 },
      { ...row, name: 'other' },
    ]);
    const auctions = await fetchNameAuctions();
    expect(auctions.map((a) => a.name)).toEqual(['spare', 'other']);
    expect(fetchCallsFor('/arbitrary/resources/search')).toEqual([
      '/arbitrary/resources/search?mode=ALL&service=DOCUMENT&identifier=q-store-nameauction&prefix=true&includemetadata=true&reverse=true&limit=100&offset=0',
    ]);
  });
});

describe('bids', () => {
  const bid = (
    name: string,
    identifier: string,
    text: string,
    created = 100,
    updated?: number
  ): QdnRow => ({
    name,
    service: 'DOCUMENT',
    identifier,
    created,
    ...(updated !== undefined && { updated }),
    metadata: { title: 'Bid', description: text },
  });
  const prefix = 'q-store-namebid-AUCxxxx1-';

  it("are read from Core's publisher and time, this auction's exact prefix, with a changed bid marked", () => {
    expect(
      bidsFromRows(
        [
          bid('Ann', `${prefix}AAA111`, 'bid:12.5;to:spare'),
          bid('Bob', `${prefix}BBB222`, 'bid:13;to:spare', 200, 300),
          // Another auction's prefix, a longer id, another name, junk amounts.
          bid('Cy', 'q-store-namebid-AUCxxxx12-CCC333', 'bid:99;to:spare'),
          bid('Dee', `${prefix}x-DDD444`, 'bid:99;to:spare'),
          bid('Hal', `${prefix}HHH888`, 'bid:99;to:other'),
          bid('Fay', `${prefix}FFF666`, 'bid:-3;to:spare'),
          bid('Ivy', `${prefix}III999`, 'bid:1e+30;to:spare'),
          bid('Jo', `${prefix}JJJ000`, 'bid:99'),
        ],
        prefix,
        'spare'
      )
    ).toEqual([
      { id: `${prefix}AAA111`, bidder: 'Ann', amount: 12.5, created: 100 },
      {
        id: `${prefix}BBB222`,
        bidder: 'Bob',
        amount: 13,
        created: 200,
        edited: true,
      },
    ]);
  });

  it('name the auction by its encoded name', () => {
    expect(
      bidsFromRows(
        [bid('Ann', `${prefix}AAA111`, 'bid:1;to:my%20name')],
        prefix,
        'my name'
      )
    ).toHaveLength(1);
  });

  it('are read once a minute at most, unless asked for afresh', async () => {
    mockFetchRoute('/arbitrary/resources/search', [
      bid('Ann', `${prefix}AAA111`, 'bid:6;to:spare'),
    ]);
    const auction = { uid: 'AUCxxxx1', name: 'spare' };
    expect((await fetchNameBids(auction)).bids).toHaveLength(1);
    await fetchNameBids(auction);
    expect(fetchCallsFor('/arbitrary/resources/search')).toEqual([
      '/arbitrary/resources/search?mode=ALL&service=DOCUMENT&identifier=q-store-namebid-AUCxxxx1-&prefix=true&includemetadata=true&reverse=false&limit=100&offset=0',
    ]);
    await fetchNameBids(auction, { fresh: true });
    expect(fetchCallsFor('/arbitrary/resources/search')).toHaveLength(2);
  });
});
