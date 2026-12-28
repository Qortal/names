import { beforeEach, describe, expect, it } from 'vitest';
import { fromBase64 } from '../test/giftFixtures';
import {
  fetchCallsFor,
  mockFetchRoute,
  mockQortalRequest,
  qortalCallsFor,
} from '../test/setup';
import type { AuctionTerms } from '../utils/auctionRules';
import {
  auctionFromRow,
  bidsFromRows,
  endAuction,
  fetchNameAuctions,
  fetchNameBids,
  NAME_AUCTION_ID,
  placeBid,
  resetAuctionCaches,
  startAuction,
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

describe('running an auction from Names', () => {
  const terms: AuctionTerms = {
    v: 1,
    start: 1_000,
    end: 90_000_000,
    startingBid: 10,
    reserve: 50,
    extendMinutes: 5,
  };
  const searchFor = (listings: QdnRow[], bids: QdnRow[] = []) =>
    mockFetchRoute('/arbitrary/resources/search', (url) =>
      url.searchParams.get('identifier') === NAME_AUCTION_ID ? listings : bids
    );
  const bidRow = (bidder: string, amount: number, created: number): QdnRow => ({
    name: bidder,
    service: 'DOCUMENT',
    identifier: `q-store-namebid-AUCxxxx1-${bidder.slice(0, 6)}`,
    created,
    metadata: { title: 'Bid', description: `bid:${amount};to:spare` },
  });

  it("lists it in Q-Shop's format and shows it before a search has it", async () => {
    mockQortalRequest('PUBLISH_QDN_RESOURCE', { signature: 'published' });
    searchFor([]);
    expect(
      await startAuction({ name: 'spare', owner: OWNER, terms, now: 500 })
    ).toEqual({ kind: 'sent' });
    const [request] = qortalCallsFor('PUBLISH_QDN_RESOURCE');
    const uid = /^nameauc:([A-Za-z0-9]{8});/.exec(
      String(request.description)
    )?.[1];
    expect(request).toMatchObject({
      name: 'spare',
      service: 'DOCUMENT',
      identifier: NAME_AUCTION_ID,
      filename: 'auction.json',
      title: 'Name auction',
      description: `nameauc:${uid};s:1000;e:90000000;b:10;r:50;x:5;o:${OWNER}`,
    });
    expect(fromBase64(String(request.data64))).toEqual({
      v: 1,
      name: 'spare',
      owner: OWNER,
      uid,
      terms,
      created: 500,
    });
    const listedRow: QdnRow = {
      name: 'spare',
      identifier: NAME_AUCTION_ID,
      created: 600,
      metadata: {
        title: 'Name auction',
        description: String(request.description),
      },
    };
    // Any app reads the same terms back.
    expect(auctionFromRow(listedRow)?.terms).toEqual(terms);
    expect((await fetchNameAuctions()).map((a) => [a.uid, a.created])).toEqual([
      [uid, 500],
    ]);
    // Once the search lists it, the search's copy is the one shown.
    searchFor([listedRow]);
    expect((await fetchNameAuctions()).map((a) => [a.uid, a.created])).toEqual([
      [uid, 600],
    ]);
  });

  it('says a declined listing published nothing', async () => {
    mockQortalRequest('PUBLISH_QDN_RESOURCE', () => {
      throw new Error('User declined request');
    });
    searchFor([]);
    expect(
      await startAuction({ name: 'spare', owner: OWNER, terms, now: 500 })
    ).toEqual({ kind: 'declined' });
    expect(await fetchNameAuctions()).toEqual([]);
  });

  it('ends one with no bids under a tombstone, gone at once', async () => {
    mockQortalRequest('PUBLISH_QDN_RESOURCE', { signature: 'published' });
    searchFor([row]);
    expect(await fetchNameAuctions()).toHaveLength(1);
    expect(await endAuction(auctionFromRow(row)!)).toEqual({ kind: 'sent' });
    const [request] = qortalCallsFor('PUBLISH_QDN_RESOURCE');
    expect(request).toMatchObject({
      name: 'spare',
      service: 'DOCUMENT',
      identifier: NAME_AUCTION_ID,
      filename: 'auction.json',
      title: 'deleted',
      description: 'deleted',
      tags: ['deleted'],
    });
    expect(fromBase64(String(request.data64))).toEqual({ deleted: true });
    // The search still lists the old listing for a while.
    expect(await fetchNameAuctions()).toEqual([]);
  });

  it('shows one that was started again after it was ended', async () => {
    mockQortalRequest('PUBLISH_QDN_RESOURCE', { signature: 'published' });
    // The search as QDN has it: one row for the name, with the time of the
    // first publish ever.
    const list = () => {
      const [last] = qortalCallsFor('PUBLISH_QDN_RESOURCE').slice(-1);
      searchFor([
        {
          name: 'spare',
          identifier: NAME_AUCTION_ID,
          created: 600,
          metadata: {
            title: String(last.title),
            description: String(last.description),
            tags: last.tags as string[] | undefined,
          },
        },
      ]);
    };
    const startingBids = async () =>
      (await fetchNameAuctions()).map((auction) => auction.terms.startingBid);

    await startAuction({ name: 'spare', owner: OWNER, terms, now: 500 });
    list();
    const [first] = await fetchNameAuctions();
    // The starting bid was wrong.
    await endAuction(first);
    list();
    expect(await startingBids()).toEqual([]);
    await startAuction({
      name: 'spare',
      owner: OWNER,
      terms: { ...terms, startingBid: 20 },
    });
    expect(await startingBids()).toEqual([20]);
    list();
    expect(await startingBids()).toEqual([20]);
  });

  it('ends none that has a bid to honour, or whose bids are unknown', async () => {
    mockQortalRequest('PUBLISH_QDN_RESOURCE', { signature: 'published' });
    const auction = auctionFromRow(row)!;
    searchFor([row]);
    expect((await fetchNameBids(auction)).bids).toEqual([]);
    // Someone bids after that read: while it runs, any bid counts.
    searchFor([row], [bidRow('Taker', 20, 1_200)]);
    expect(await endAuction(auction, 1_500)).toEqual({ kind: 'has_bids' });
    // Once it's over, the winner's.
    searchFor([row], [bidRow('Taker', 60, 1_200)]);
    expect(await endAuction(auction, 99_000_000)).toEqual({ kind: 'has_bids' });
    mockFetchRoute(
      '/arbitrary/resources/search',
      () => new Response('busy', { status: 500 })
    );
    expect(await endAuction(auction, 1_500)).toEqual({ kind: 'unread' });
    expect(qortalCallsFor('PUBLISH_QDN_RESOURCE')).toEqual([]);
    // Below the reserve nobody won.
    searchFor([row], [bidRow('Taker', 6, 1_200)]);
    expect(await endAuction(auction, 99_000_000)).toEqual({ kind: 'sent' });
  });

  it("places a bid after reading the latest ones, in Q-Shop's format", async () => {
    mockQortalRequest('PUBLISH_QDN_RESOURCE', { signature: 'published' });
    searchFor([row], []);
    const auction = auctionFromRow(row)!;
    const outcome = await placeBid({
      auction,
      bidder: 'Taker',
      amount: 6,
      now: () => 1_500,
    });
    expect(outcome.kind).toBe('placed');
    expect(
      fetchCallsFor('/arbitrary/resources/search').some((path) =>
        path.includes('q-store-namebid-AUCxxxx1-')
      )
    ).toBe(true);
    const [request] = qortalCallsFor('PUBLISH_QDN_RESOURCE');
    expect(request).toMatchObject({
      name: 'Taker',
      service: 'DOCUMENT',
      filename: 'bid.json',
      title: 'Bid',
      description: 'bid:6;to:spare',
    });
    expect(String(request.identifier)).toMatch(
      /^q-store-namebid-AUCxxxx1-[A-Za-z0-9]{6}$/
    );
    expect(fromBase64(String(request.data64))).toEqual({
      v: 1,
      name: 'spare',
      auction: 'AUCxxxx1',
      amount: 6,
      coin: 'QORT',
      created: 1_500,
    });
    // It counts here at once, before the search lists it.
    const { bids } = await fetchNameBids(auction);
    expect(bids.map((bid) => [bid.bidder, bid.amount])).toEqual([['Taker', 6]]);
  });

  it('places nothing when someone bid meanwhile, or it has closed', async () => {
    mockQortalRequest('PUBLISH_QDN_RESOURCE', { signature: 'published' });
    searchFor([row], [bidRow('Other', 20, 1_200)]);
    const auction = auctionFromRow(row)!;
    const outbid = await placeBid({
      auction,
      bidder: 'Taker',
      amount: 10,
      now: () => 1_500,
    });
    expect(outbid.kind).toBe('outbid');
    expect(outbid.kind === 'outbid' && outbid.state.minNext).toBe(20.5);
    const closed = await placeBid({
      auction,
      bidder: 'Taker',
      amount: 30,
      // The bid at 1.2 s came in the last five minutes: the end moved to 301.2 s.
      now: () => 400_000,
    });
    expect(closed.kind).toBe('closed');
    expect(qortalCallsFor('PUBLISH_QDN_RESOURCE')).toHaveLength(0);
  });

  it('says a declined bid placed nothing', async () => {
    mockQortalRequest('PUBLISH_QDN_RESOURCE', () => {
      throw { error: { cancelled: true } };
    });
    searchFor([row], []);
    const auction = auctionFromRow(row)!;
    expect(
      await placeBid({ auction, bidder: 'Taker', amount: 6, now: () => 1_500 })
    ).toEqual({ kind: 'declined' });
    expect((await fetchNameBids(auction, { fresh: true })).bids).toEqual([]);
  });
});
