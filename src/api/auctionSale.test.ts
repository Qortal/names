import { beforeEach, describe, expect, it } from 'vitest';
import {
  fromBase64,
  GIVER,
  GIVER_KEY,
  mockSales,
  NOW,
  REFERENCE,
  sign,
  signedSale,
  TAKER,
  TAKER_KEY,
  toBase64,
} from '../test/giftFixtures';
import {
  fetchCallsFor,
  mockFetchRoute,
  mockQortalRequest,
  qortalCallsFor,
} from '../test/setup';
import type { Bid } from '../utils/auctionRules';
import { base58Decode } from '../utils/base58';
import { decodeSellName, toAtomic, TX_EXPIRY_MS } from '../utils/sellNameTx';
import type { NameAuction, QdnRow } from './auctions';
import {
  fetchNameSale,
  isLiveSale,
  listAuctionSale,
  nameSaleDescription,
  nameSaleFromRow,
  nameSaleIdentifier,
  resetAuctionSaleCaches,
  saleProblem,
  signSaleFor,
  type NameSaleDoc,
  type SaleStep,
} from './auctionSale';
import { resetNamesApiCaches } from './names';

const DAY = 86_400_000;
const MARGIN = 10 * 60_000;

const auction: NameAuction = {
  name: 'spare',
  uid: 'AUCxxxx1',
  owner: GIVER,
  created: NOW - 3 * DAY,
  terms: {
    v: 1,
    start: NOW - 3 * DAY,
    end: NOW - DAY,
    startingBid: 5,
    extendMinutes: 5,
  },
};

const winner: Bid = {
  id: 'q-store-namebid-AUCxxxx1-AAA111',
  bidder: 'Taker',
  amount: 12.5,
  created: NOW - 2 * DAY,
};

function saleDoc(overrides: Partial<NameSaleDoc> = {}): NameSaleDoc {
  return {
    v: 1,
    name: 'spare',
    auction: 'AUCxxxx1',
    amount: 12.5,
    buyer: 'Taker',
    buyerAddress: TAKER,
    seller: GIVER,
    sale: signedSale('spare', 12.5, NOW),
    until: NOW + TX_EXPIRY_MS - MARGIN,
    created: NOW,
    ...overrides,
  };
}

beforeEach(() => {
  resetAuctionSaleCaches();
  resetNamesApiCaches();
  mockFetchRoute('/arbitrary/resources/search', []);
  mockSales(false);
});

describe("the sale's search row", () => {
  it('says who it is for, at what, until when', () => {
    const row: QdnRow = {
      name: 'spare',
      identifier: nameSaleIdentifier('AUCxxxx1'),
      metadata: {
        title: 'Name sale',
        description: nameSaleDescription({
          auction: 'AUCxxxx1',
          buyer: 'Tak er',
          amount: 12.5,
          until: 123,
        }),
      },
    };
    expect(row.metadata?.description).toBe(
      'namesale:AUCxxxx1;to:Tak%20er;b:12.5;u:123'
    );
    expect(nameSaleFromRow(row, auction)).toEqual({
      to: 'Tak er',
      amount: 12.5,
      until: 123,
    });
    expect(nameSaleFromRow({ ...row, name: 'other' }, auction)).toBeNull();
    expect(
      nameSaleFromRow({ ...row, identifier: 'q-store-namesale-B' }, auction)
    ).toBeNull();
    expect(
      nameSaleFromRow(
        {
          ...row,
          metadata: { title: 'deleted', description: 'deleted' },
        },
        auction
      )
    ).toBeNull();
  });

  it('is live for its winner, at their bid, in time', () => {
    const note = { to: 'Taker', amount: 12.5, until: NOW + 1 };
    expect(isLiveSale(note, winner, NOW)).toBe(true);
    expect(isLiveSale(note, { ...winner, bidder: 'Other' }, NOW)).toBe(false);
    expect(isLiveSale(note, { ...winner, amount: 13 }, NOW)).toBe(false);
    expect(isLiveSale(note, winner, NOW + 1)).toBe(false);
    expect(isLiveSale(null, winner, NOW)).toBe(false);
  });
});

describe('the seller signs the sale over to the winner', () => {
  function mockSeller() {
    mockFetchRoute('/names/Taker', { name: 'Taker', owner: TAKER });
    mockFetchRoute(`/addresses/${TAKER}`, {
      address: TAKER,
      publicKey: TAKER_KEY,
    });
    mockFetchRoute(`/addresses/${GIVER}`, {
      address: GIVER,
      publicKey: GIVER_KEY,
      reference: REFERENCE,
    });
    mockFetchRoute('/transactions/unitfee', '1000000');
  }
  const seller = { address: GIVER, publicKey: GIVER_KEY, name: 'Giver' };

  it('signs it without sending it, then publishes it and a Q-Mail, encrypted for both', async () => {
    mockSeller();
    mockQortalRequest('SIGN_TRANSACTION', (request) =>
      sign(String(request.unsignedBytes))
    );
    mockQortalRequest('PUBLISH_MULTIPLE_QDN_RESOURCES', true);
    const until = NOW + TX_EXPIRY_MS - MARGIN;
    expect(
      await signSaleFor({ auction, winner, seller, now: () => NOW })
    ).toEqual({ kind: 'sent', until });

    const [signRequest] = qortalCallsFor('SIGN_TRANSACTION');
    expect(signRequest.process).toBe(false);
    const tx = decodeSellName(base58Decode(String(signRequest.unsignedBytes))!);
    expect(tx).toMatchObject({ name: 'spare', amount: toAtomic(12.5) });

    const [publish] = qortalCallsFor('PUBLISH_MULTIPLE_QDN_RESOURCES');
    expect(publish).toMatchObject({
      encrypt: true,
      publicKeys: [GIVER_KEY, TAKER_KEY],
    });
    const [sale, mail] = publish.resources as Array<Record<string, unknown>>;
    expect(sale).toMatchObject({
      name: 'spare',
      service: 'DOCUMENT_PRIVATE',
      identifier: 'q-store-namesale-AUCxxxx1',
      title: 'Name sale',
      description: `namesale:AUCxxxx1;to:Taker;b:12.5;u:${until}`,
    });
    expect(fromBase64(String(sale.data64))).toEqual({
      v: 1,
      name: 'spare',
      auction: 'AUCxxxx1',
      amount: 12.5,
      buyer: 'Taker',
      buyerAddress: TAKER,
      seller: GIVER,
      sale: sign(String(signRequest.unsignedBytes)),
      until,
      created: NOW,
    });
    expect(mail).toMatchObject({ name: 'Giver', service: 'MAIL_PRIVATE' });
    expect(String(mail.identifier)).toMatch(
      /^qortal_qmail_Taker_xxxxxx_mail_[A-Za-z0-9]{8}$/
    );
    const letter = fromBase64(String(mail.data64));
    expect(letter).toMatchObject({ recipient: 'Taker', version: 1 });
    expect(letter.htmlContent).toContain(
      'qortal://APP/Names/market?name=spare'
    );
    // It shows as signed at once, before a search lists it.
    expect(await fetchNameSale(auction)).toEqual({
      to: 'Taker',
      amount: 12.5,
      until,
    });
  });

  it("signs nothing for a winner whose account can't be found", async () => {
    mockSeller();
    mockFetchRoute('/names/Taker', { error: 401, message: 'name unknown' });
    mockQortalRequest('SIGN_TRANSACTION', (request) =>
      sign(String(request.unsignedBytes))
    );
    expect(
      await signSaleFor({ auction, winner, seller, now: () => NOW })
    ).toEqual({ kind: 'failed', reason: 'winner' });
    expect(qortalCallsFor('SIGN_TRANSACTION')).toHaveLength(0);
  });

  it('publishes nothing when the seller declines the signature', async () => {
    mockSeller();
    mockQortalRequest('SIGN_TRANSACTION', () => {
      throw new Error('User declined request');
    });
    mockQortalRequest('PUBLISH_MULTIPLE_QDN_RESOURCES', true);
    expect(
      await signSaleFor({ auction, winner, seller, now: () => NOW })
    ).toEqual({ kind: 'declined' });
    expect(qortalCallsFor('PUBLISH_MULTIPLE_QDN_RESOURCES')).toHaveLength(0);
  });
});

describe('the winner buys it', () => {
  it('takes only a sale of the name at their bid, made for them, in time', () => {
    expect('tx' in saleProblem(saleDoc(), auction, winner, NOW)).toBe(true);
    expect(saleProblem(null, auction, winner, NOW)).toEqual({
      problem: 'not_this',
    });
    expect(
      saleProblem(saleDoc({ auction: 'OTHERuid' }), auction, winner, NOW)
    ).toEqual({ problem: 'not_this' });
    expect(
      saleProblem(saleDoc({ buyer: 'Other' }), auction, winner, NOW)
    ).toEqual({ problem: 'someone_else' });
    expect(
      saleProblem(saleDoc({ sale: 'nonsense' }), auction, winner, NOW)
    ).toEqual({ problem: 'unreadable' });
    expect(
      saleProblem(
        saleDoc({ sale: signedSale('spare', 9, NOW) }),
        auction,
        winner,
        NOW
      )
    ).toEqual({ problem: 'other_amount' });
    expect(
      saleProblem(
        saleDoc({ sale: signedSale('other', 12.5, NOW) }),
        auction,
        winner,
        NOW
      )
    ).toEqual({ problem: 'other_name' });
    expect(
      saleProblem(saleDoc(), auction, winner, NOW + TX_EXPIRY_MS - MARGIN)
    ).toEqual({ problem: 'expired' });
  });

  it("opens the seller's sale, sends it and waits until the name is on sale", async () => {
    const doc = saleDoc();
    let sent = '';
    mockQortalRequest('FETCH_QDN_RESOURCE', 'encrypted');
    mockQortalRequest('DECRYPT_DATA', toBase64(doc));
    mockFetchRoute('/names/spare', () =>
      sent
        ? { name: 'spare', owner: GIVER, isForSale: true, salePrice: 12.5 }
        : { name: 'spare', owner: GIVER, isForSale: false }
    );
    mockFetchRoute(`/addresses/${GIVER}`, {
      address: GIVER,
      publicKey: GIVER_KEY,
    });
    mockFetchRoute('/addresses/balance/', '100');
    mockFetchRoute('/names/primary/', {});
    mockFetchRoute('/transactions/unconfirmed', []);
    mockFetchRoute('/transactions/unitfee', '1000000');
    mockFetchRoute('/transactions/process', (_url, init) => {
      sent = String(init?.body);
      return 'true';
    });
    const steps: SaleStep[] = [];
    const result = await listAuctionSale({
      auction,
      winner,
      buyer: { address: TAKER, publicKey: TAKER_KEY },
      onStep: (step) => steps.push(step),
      now: () => NOW,
      sleep: async () => {},
    });
    expect(result).toEqual({ kind: 'listed' });
    expect(steps).toEqual(['reading', 'checking', 'listing', 'waiting']);
    expect(sent).toBe(doc.sale);
    expect(qortalCallsFor('FETCH_QDN_RESOURCE')[0]).toMatchObject({
      name: 'spare',
      service: 'DOCUMENT_PRIVATE',
      identifier: 'q-store-namesale-AUCxxxx1',
    });
  });

  it('sends nothing when the sale is for someone else', async () => {
    mockQortalRequest('FETCH_QDN_RESOURCE', 'encrypted');
    mockQortalRequest('DECRYPT_DATA', toBase64(saleDoc({ buyer: 'Other' })));
    mockFetchRoute('/transactions/process', 'true');
    expect(
      await listAuctionSale({
        auction,
        winner,
        buyer: { address: TAKER, publicKey: TAKER_KEY },
        now: () => NOW,
        sleep: async () => {},
      })
    ).toEqual({ kind: 'failed', reason: 'someone_else' });
    expect(fetchCallsFor('/transactions/process')).toHaveLength(0);
  });
});
