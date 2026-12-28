import { beforeEach, describe, expect, it } from 'vitest';
import { mockChain } from '../test/chain';
import { fromBase64 } from '../test/giftFixtures';
import {
  fetchCallsFor,
  mockFetchRoute,
  mockQortalRequest,
  qortalCallsFor,
} from '../test/setup';
import type { AuctionTerms } from '../utils/auctionRules';
import { resetConfirmCaches } from './auctionConfirm';
import {
  auctionFromRow,
  bidsFromRows,
  endAuction,
  fetchNameAuctions,
  fetchNameBids,
  freshStanding,
  NAME_AUCTION_ID,
  placeBid,
  resetAuctionCaches,
  startAuction,
  type QdnRow,
} from './auctions';
import { resetPublishCaches } from './publishes';

const OWNER = 'QSe11erAddressxxxxxxxxxxxxxxxxxxx';
const description = `nameauc:AUCxxxx1;s:1000;e:2000;b:5;r:8;n:50;x:5;o:${OWNER}`;
const row: QdnRow = {
  name: 'spare',
  service: 'DOCUMENT',
  identifier: NAME_AUCTION_ID,
  created: 950,
  metadata: { title: 'Name auction', description },
};

let chain: ReturnType<typeof mockChain>;
beforeEach(() => {
  resetAuctionCaches();
  resetConfirmCaches();
  resetPublishCaches();
  chain = mockChain(99_000_000);
});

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

  it('count only when their seller published them', async () => {
    const listed = (name: string, by: string | null): QdnRow => {
      if (by) chain.txs.set(name, { creatorAddress: by, blockHeight: 960 });
      return { ...row, name, latestSignature: name };
    };
    mockFetchRoute('/arbitrary/resources/search', [
      listed('spare', OWNER),
      // Left behind by an earlier owner, in the name of the one they sold it to.
      listed('trap', 'QEar1ierOwnerxxxxxxxxxxxxxxxxxxxx'),
      // The node can't say.
      listed('unsure', null),
      // It ended before those asked for: nobody needs to know.
      {
        ...listed('old', null),
        metadata: { description: description.replace('e:2000', 'e:1500') },
      },
    ]);
    const names = async (since?: number) =>
      (await fetchNameAuctions(since)).map((auction) => auction.name);
    expect(await names(1_600)).toEqual(['spare', 'unsure']);
    expect(fetchCallsFor('/transactions/signature/old')).toEqual([]);
    expect(await names()).toEqual(['spare', 'unsure', 'old']);
  });
});

describe('bids', () => {
  const bid = (
    name: string,
    identifier: string,
    text: string,
    created = 1_100,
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
          bid('Bob', `${prefix}BBB222`, 'bid:13;to:spare', 1_200, 1_300),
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
      { id: `${prefix}AAA111`, bidder: 'Ann', amount: 12.5, created: 1_100 },
      {
        id: `${prefix}BBB222`,
        bidder: 'Bob',
        amount: 13,
        created: 1_200,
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
    const auction = auctionFromRow(row)!;
    expect((await fetchNameBids(auction)).bids).toHaveLength(1);
    await fetchNameBids(auction);
    expect(fetchCallsFor('/arbitrary/resources/search')).toEqual([
      '/arbitrary/resources/search?mode=ALL&service=DOCUMENT&identifier=q-store-namebid-AUCxxxx1-&prefix=true&includemetadata=true&reverse=false&limit=100&offset=0',
    ]);
    await fetchNameBids(auction, { fresh: true });
    expect(fetchCallsFor('/arbitrary/resources/search')).toHaveLength(2);
  });

  describe('the search has no metadata for', () => {
    const auction = auctionFromRow(row)!;
    const id = `${prefix}BBB222`;
    let found: object | null;
    const bare = (metadataHash?: string): QdnRow => {
      chain.txs.set('sigBob', {
        creatorAddress: 'QBob',
        blockHeight: 1_300,
        metadataHash,
      });
      return {
        name: 'Bob',
        service: 'DOCUMENT',
        identifier: id,
        created: 1_200,
        latestSignature: 'sigBob',
      };
    };
    const search = (...rows: QdnRow[]) =>
      mockFetchRoute('/arbitrary/resources/search', rows);
    const amounts = async () => {
      const read = await fetchNameBids(auction, { fresh: true });
      return {
        bids: read.bids.map((one) => [one.bidder, one.amount]),
        unread: read.unread.map((one) => one.bidder),
      };
    };

    beforeEach(() => {
      found = null;
      mockFetchRoute(
        `/arbitrary/metadata/DOCUMENT/Bob/${id}`,
        () =>
          found ??
          new Response('{"error":1401,"message":"file not found"}', {
            status: 404,
          })
      );
    });

    it('are read from it when the node finds it', async () => {
      search(bare('hash'));
      found = { title: 'Bid', description: 'bid:13;to:spare' };
      expect(await amounts()).toEqual({ bids: [['Bob', 13]], unread: [] });
    });

    it('stay unread until then', async () => {
      search(bid('Ann', `${prefix}AAA111`, 'bid:12;to:spare'), bare('hash'));
      expect(await amounts()).toEqual({ bids: [['Ann', 12]], unread: ['Bob'] });
    });

    it("aren't bids when they were published without", async () => {
      search(bare());
      expect(await amounts()).toEqual({ bids: [], unread: [] });
      expect(fetchCallsFor('/arbitrary/metadata/')).toEqual([]);
    });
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
  const bidRow = (bidder: string, amount: number, created: number): QdnRow => {
    chain.txs.set(bidder, {
      creatorAddress: `Q${bidder}`,
      blockHeight: created + 60_000,
    });
    return {
      name: bidder,
      service: 'DOCUMENT',
      identifier: `q-store-namebid-AUCxxxx1-${bidder.slice(0, 6)}`,
      created,
      latestSignature: bidder,
      metadata: { title: 'Bid', description: `bid:${amount};to:spare` },
    };
  };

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
    chain.last = 1_400;
    expect(await endAuction(auction, 1_500)).toEqual({ kind: 'has_bids' });
    // Once it's over, the winner's.
    searchFor([row], [bidRow('Taker', 60, 1_200)]);
    chain.last = 99_000_000;
    expect(await endAuction(auction, 99_000_000)).toEqual({ kind: 'has_bids' });
    mockFetchRoute(
      '/arbitrary/resources/search',
      () => new Response('busy', { status: 500 })
    );
    expect(await endAuction(auction, 1_500)).toEqual({ kind: 'unread' });
    // The node can't say whether the chain had the bid in time.
    searchFor([row], [bidRow('Taker', 60, 1_200)]);
    chain.away.add('Taker');
    resetPublishCaches();
    expect(await endAuction(auction, 99_000_000)).toEqual({ kind: 'unread' });
    chain.away.clear();
    expect(qortalCallsFor('PUBLISH_QDN_RESOURCE')).toEqual([]);
    // Below the reserve nobody won.
    searchFor([row], [bidRow('Taker', 6, 1_200)]);
    expect(await endAuction(auction, 99_000_000)).toEqual({ kind: 'sent' });
  });

  it("places a bid after reading the latest ones, in Q-Shop's format", async () => {
    mockQortalRequest('PUBLISH_QDN_RESOURCE', { signature: 'published' });
    searchFor([row], []);
    chain.last = 1_400;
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
    const seen = async () =>
      (await fetchNameBids(auction, { fresh: true })).bids.map((bid) => [
        bid.bidder,
        bid.amount,
        bid.signature,
      ]);
    const mine = ['Taker', 6, undefined];
    expect(await seen()).toEqual([mine]);
    // Someone else takes its identifier.
    const identifier = String(request.identifier);
    const theirs = { ...bidRow('Mal', 9, 1_600), identifier };
    searchFor([row], [theirs]);
    expect(await seen()).toEqual([['Mal', 9, 'Mal'], mine]);
    // The search has it, but not yet what it says.
    const listed = { ...bidRow('Taker', 6, 1_500), identifier };
    chain.txs.set('Taker', { creatorAddress: 'QTaker', metadataHash: 'hash' });
    searchFor([row], [{ ...listed, metadata: undefined }]);
    expect(await seen()).toEqual([['Taker', 6, 'Taker']]);
    searchFor([row], [listed]);
    expect(await seen()).toEqual([['Taker', 6, 'Taker']]);
  });

  it('places nothing when someone bid meanwhile, or it has closed', async () => {
    mockQortalRequest('PUBLISH_QDN_RESOURCE', { signature: 'published' });
    searchFor([row], [bidRow('Other', 20, 1_200)]);
    chain.last = 1_400;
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
    chain.last = 1_400;
    const auction = auctionFromRow(row)!;
    expect(
      await placeBid({ auction, bidder: 'Taker', amount: 6, now: () => 1_500 })
    ).toEqual({ kind: 'declined' });
    expect((await fetchNameBids(auction, { fresh: true })).bids).toEqual([]);
  });
});

describe('what the chain says of the bids', () => {
  const T0 = 1_000_000_000;
  const at = (minutes: number) => T0 + minutes * 60_000;
  /** It runs for an hour; a bid counts when a block had it ten minutes later. */
  const auctionOf = (name: string) =>
    auctionFromRow({
      ...row,
      name,
      metadata: {
        title: 'Name auction',
        description: `nameauc:AUCxxxx1;s:${at(0)};e:${at(60)};b:10;x:0;o:${OWNER}`,
      },
    })!;
  const auction = auctionOf('spare');
  const bid = (
    bidder: string,
    amount: number,
    minute: number,
    block = minute + 1,
    to = 'spare'
  ): QdnRow => {
    chain.txs.set(bidder, {
      creatorAddress: `Q${bidder}`,
      blockHeight: at(block),
      metadataHash: 'hash',
    });
    return {
      name: bidder,
      service: 'DOCUMENT',
      identifier: `q-store-namebid-AUCxxxx1-${bidder}`,
      created: at(minute),
      latestSignature: bidder,
      metadata: { title: 'Bid', description: `bid:${amount};to:${to}` },
    };
  };
  const search = (...rows: QdnRow[]) =>
    mockFetchRoute('/arbitrary/resources/search', rows);
  const winner = async () => {
    const standing = await freshStanding(auction, at(300));
    return standing && (standing.winner?.bidder ?? 'nobody');
  };

  it('names no winner before the node has the blocks a last bid can be in', async () => {
    search(bid('Ann', 100, 20));
    chain.last = at(70) - 1;
    expect(await winner()).toBeNull();
    chain.last = at(70);
    expect(await winner()).toBe('Ann');
    search();
    chain.last = at(40);
    mockQortalRequest('PUBLISH_QDN_RESOURCE', { signature: 'published' });
    expect(await endAuction(auction, at(300))).toEqual({ kind: 'unread' });
    expect(qortalCallsFor('PUBLISH_QDN_RESOURCE')).toEqual([]);
  });

  it('names none from what the node said before it caught up', async () => {
    // It gets the blocks, with Bob's bid in one, right after it was asked.
    const catchUp = () => (chain.last = at(200));
    chain.last = at(40);
    mockFetchRoute('/arbitrary/resources/search', () => {
      catchUp();
      return [bid('Ann', 100, 20)];
    });
    expect(await winner()).toBeNull();

    chain.last = at(40);
    const rows = [bid('Ann', 100, 20), bid('Bob', 250, 50)];
    search(...rows);
    mockFetchRoute('/transactions/signature/Bob', () => {
      const early = chain.last < at(200);
      catchUp();
      return { creatorAddress: 'QBob', ...(!early && { blockHeight: at(51) }) };
    });
    expect(await winner()).toBeNull();
    expect(await winner()).toBe('Bob');
  });

  it("lets nobody be outbid by a bid that wasn't there at its time", async () => {
    mockQortalRequest('PUBLISH_QDN_RESOURCE', { signature: 'published' });
    // The most a bid can be, dated twenty minutes back: nothing could beat it.
    search(bid('Mal', 10, 10), bid('Mal2', 10_000_000, 5, 25));
    chain.last = at(29);
    const outcome = await placeBid({
      auction,
      bidder: 'Ann',
      amount: 500,
      now: () => at(30),
    });
    expect(outcome.kind).toBe('placed');
  });

  it('keeps the bids of two auctions with one identifier apart', async () => {
    search(bid('Ann', 100, 20));
    expect((await fetchNameBids(auctionOf('copy'))).bids).toEqual([]);
    expect((await fetchNameBids(auction)).bids).toHaveLength(1);
  });

  it("doesn't end an auction somebody has bid on when it can't read how much", async () => {
    mockQortalRequest('PUBLISH_QDN_RESOURCE', { signature: 'published' });
    const bare = { ...bid('Ann', 100, 20), metadata: undefined };
    mockFetchRoute(
      '/arbitrary/metadata/',
      () => new Response('{"error":1401}', { status: 404 })
    );
    search(bare);
    expect(await endAuction(auction, at(30))).toEqual({ kind: 'unread' });
    expect(qortalCallsFor('PUBLISH_QDN_RESOURCE')).toEqual([]);
    // One from before it opened doesn't count, whatever it says.
    search({ ...bare, created: at(-5) });
    expect(await endAuction(auction, at(30))).toEqual({ kind: 'sent' });
  });

  it('asks for few missing bids at once, and only for those that can count', async () => {
    let open = 0;
    let most = 0;
    const asked: string[] = [];
    mockFetchRoute('/arbitrary/metadata/', async ({ pathname }) => {
      asked.push(pathname.split('-').pop() ?? '');
      most = Math.max(most, ++open);
      await new Promise((resolve) => setTimeout(resolve, 5));
      open--;
      return { title: 'Bid', description: 'bid:12;to:spare' };
    });
    const names = ['A', 'B', 'C', 'D', 'E', 'F'];
    const bare = (row: QdnRow) => ({ ...row, metadata: undefined });
    search(
      ...names.map((name, i) => bare(bid(name, 1, 20 + i))),
      bare(bid('Before', 1, -1)),
      bare(bid('After', 1, 61)),
      { ...bare(bid('Odd', 1, 30)), identifier: 'q-store-namebid-AUCxxxx1-?' }
    );
    const read = await fetchNameBids(auction, { fresh: true });
    expect(read.bids.map((one) => one.bidder)).toEqual(names);
    expect(asked).toEqual(names);
    expect(most).toBe(2);
  });

  it("reads one auction's bids while the node looks for another's", async () => {
    let answer = () => {};
    const never = new Promise<void>((resolve) => (answer = resolve));
    mockFetchRoute('/arbitrary/metadata/', async ({ pathname }) => {
      if (pathname.includes('AUCother')) await never;
      return { title: 'Bid', description: 'bid:12;to:spare' };
    });
    mockFetchRoute('/arbitrary/resources/search', (url) => {
      const prefix = url.searchParams.get('identifier')!;
      const names = prefix.includes('AUCother')
        ? ['A', 'B', 'C', 'D']
        : ['Ann'];
      return names.map((name) => ({
        ...bid(name, 1, 20),
        identifier: `${prefix}${name}`,
        metadata: undefined,
      }));
    });
    const other = fetchNameBids({ ...auction, uid: 'AUCother' });
    const first = await Promise.race([
      other.then(() => 'the other'),
      fetchNameBids(auction).then(({ bids }) => bids[0]?.bidder),
    ]);
    expect(first).toBe('Ann');
    answer();
    await other;
  });

  it('counts a bid placed here by its own time once it is listed', async () => {
    mockQortalRequest('PUBLISH_QDN_RESOURCE', { signature: 'published' });
    search();
    // Hub asks first, so the bid is dated later than the press on the button.
    const args = { auction, bidder: 'Me', amount: 20, now: () => at(45) };
    expect((await placeBid(args)).kind).toBe('placed');
    chain.last = at(58);
    expect(await winner()).toBeNull();
    const [{ identifier }] = qortalCallsFor('PUBLISH_QDN_RESOURCE');
    search({ ...bid('Me', 20, 57), identifier: String(identifier) });
    chain.last = at(71);
    expect(await winner()).toBe('Me');
  });
});
