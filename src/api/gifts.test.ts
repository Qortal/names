import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  fetchCallsFor,
  mockFetchRoute,
  mockQortalRequest,
  qortalCallsFor,
} from '../test/setup';
import { base58Decode, base58Encode } from '../utils/base58';
import { decodeSellName, TX_EXPIRY_MS } from '../utils/sellNameTx';
import {
  abbreviateAddress,
  fetchGiftStatus,
  fetchOpenOffer,
  GIFT_MARGIN_MS,
  giftFromPackage,
  giftIdentifier,
  giftStatus,
  giveName,
  listGift,
  loadGifts,
  lookupRecipient,
  resetGiftCaches,
  type Gift,
  type GiftPackage,
  type ListStep,
} from './gifts';
import { resetNamesApiCaches, type NameState } from './names';
import {
  fromBase64,
  GIFT_ROW,
  giftPackage,
  GIVER,
  GIVER_KEY,
  makeGift,
  mockPublishes,
  NOW,
  OTHER,
  publishedBy,
  REFERENCE,
  sign,
  signatureOf,
  signedSale,
  TAKER,
  TAKER_KEY,
  toBase64,
} from '../test/giftFixtures';

function gift(name = 'spare', amount = 2.5): Gift {
  return makeGift(name, amount);
}

const ROW = GIFT_ROW;

/** The node's answer for a gift's own sale: the block that has it, null: it doesn't know it. */
const mockSale = (block: number | null | (() => Response), of = gift()) =>
  mockFetchRoute(
    `/transactions/signature/${signatureOf(of.pkg.sellerSignedTransaction)}`,
    () =>
      typeof block === 'function'
        ? block()
        : block === null
          ? new Response('{"error":311}', { status: 404 })
          : { creatorAddress: GIVER, blockHeight: block }
  );

const state = (
  owner: string,
  forSale = false,
  price: number | null = null
): NameState => ({ name: 'spare', owner, forSale, price });

beforeEach(() => {
  resetGiftCaches();
  resetNamesApiCaches();
});

describe("a gift package, in Q-Assets' format", () => {
  it('is named after both addresses and the day', () => {
    expect(abbreviateAddress('QXiHHZprervqeo5wv7cf1cHnD4MUU1onrq')).toBe(
      'qxionrq'
    );
    expect(abbreviateAddress('')).toBe('unk0000');
    expect(giftIdentifier(GIVER, TAKER, new Date(2026, 3, 1), 'ab12cd')).toBe(
      'nba-transfer-qgixxxx-qrexxxx-20260401-ab12cd'
    );
    expect(giftIdentifier(GIVER, TAKER)).toMatch(
      /^nba-transfer-qgixxxx-qrexxxx-\d{8}-[a-z0-9]{6}$/
    );
  });

  it('counts only when its signed sale is the name at the amount, from the giver', () => {
    expect(gift().until).toBe(NOW + TX_EXPIRY_MS - GIFT_MARGIN_MS);
    expect(gift().tx.amount).toBe(250_000_000n);
    const bad: Array<Partial<GiftPackage>> = [
      { version: 2 as 1 },
      { type: 'other' as 'qassets-nba-transfer' },
      { amount: 3 },
      { amount: 0 },
      { transferName: 'other' },
      { sellerSignedTransaction: 'not base58 0OIl' },
      // Unsigned.
      {
        sellerSignedTransaction: base58Encode(
          base58Decode(signedSale('spare', 2.5))!.slice(0, -64)
        ),
      },
      { transferor: { address: GIVER, publicKey: TAKER_KEY } },
    ];
    for (const overrides of bad) {
      expect(
        giftFromPackage(ROW, giftPackage('spare', 2.5, overrides))
      ).toBeNull();
    }
    expect(giftFromPackage(ROW, null)).toBeNull();
  });

  it('stands where the name stands', () => {
    const g = gift();
    expect(giftStatus(g, state(GIVER), NOW)).toBe('open');
    expect(giftStatus(g, state(GIVER), g.until)).toBe('expired');
    expect(giftStatus(g, state(GIVER, true, 2.5), g.until + 1)).toBe('listed');
    expect(giftStatus(g, state(GIVER, true, 9), NOW)).toBe('elsewhere');
    expect(giftStatus(g, state(TAKER), NOW)).toBe('given');
    expect(giftStatus(g, state(OTHER), NOW)).toBe('taken');
    expect(giftStatus(g, state(''), NOW)).toBe('gone');
    expect(giftStatus(g, null, NOW)).toBe('unknown');
  });

  it('is over once its sale was in a block and the name is off sale again', async () => {
    const node = { name: 'spare', owner: GIVER, isForSale: false };
    mockFetchRoute('/names/spare', node);
    const status = () => fetchGiftStatus(gift(), NOW);
    mockSale(null);
    expect(await status()).toBe('open');
    mockSale(() => new Response('busy', { status: 503 }));
    expect(await status()).toBe('open');
    // Core takes a sale once, so they can't put it on sale again.
    mockSale(200);
    expect(await status()).toBe('expired');
    // A block may have it only since the name was read: then it is on sale.
    resetGiftCaches();
    mockSale(() => {
      mockFetchRoute('/names/spare', {
        ...node,
        isForSale: true,
        salePrice: '2.5',
      });
      return new Response(
        JSON.stringify({ creatorAddress: GIVER, blockHeight: 200 })
      );
    });
    expect(await status()).toBe('listed');
  });
});

describe('giving a name', () => {
  const recipient = { address: TAKER, name: 'Taker', publicKey: TAKER_KEY };
  const giver = { address: GIVER, publicKey: GIVER_KEY, primaryName: 'Giver' };

  beforeEach(() => {
    mockFetchRoute('/transactions/unitfee', '1000000');
    mockFetchRoute(`/addresses/${GIVER}`, {
      address: GIVER,
      reference: REFERENCE,
      publicKey: GIVER_KEY,
    });
  });

  it("signs a sale at the giver's price and publishes it encrypted for both", async () => {
    mockQortalRequest('SIGN_TRANSACTION', (request) =>
      sign(String(request.unsignedBytes))
    );
    mockQortalRequest('PUBLISH_QDN_RESOURCE', { signature: 'pub' });
    const result = await giveName({
      name: 'spare',
      amount: 2.5,
      giver,
      recipient,
      now: () => NOW,
    });
    expect(result.kind).toBe('sent');

    const [signRequest] = qortalCallsFor('SIGN_TRANSACTION');
    // Signed, never sent: Hub would put the name on open sale at once.
    expect(signRequest.process).toBe(false);
    const unsigned = decodeSellName(
      base58Decode(String(signRequest.unsignedBytes))!
    )!;
    expect(unsigned).toEqual({
      timestamp: NOW,
      txGroupId: 0,
      reference: base58Decode(REFERENCE),
      ownerPublicKey: base58Decode(GIVER_KEY),
      name: 'spare',
      amount: 250_000_000n,
      fee: 1_000_000n,
    });

    const [publish] = qortalCallsFor('PUBLISH_QDN_RESOURCE');
    const { data64, ...request } = publish;
    expect(request).toEqual({
      action: 'PUBLISH_QDN_RESOURCE',
      name: 'Giver',
      service: 'DOCUMENT_PRIVATE',
      identifier: expect.stringMatching(
        /^nba-transfer-qgixxxx-qrexxxx-20261219-[a-z0-9]{6}$/
      ),
      title: 'NBA transfer package for spare',
      description:
        'Signed name-transfer package prepared by Names for the intended transferee.',
      tags: ['qassets-nba', 'qassets-nba-transfer', 'encryption - direct'],
      encrypt: true,
      publicKeys: [TAKER_KEY, GIVER_KEY],
    });
    const pkg = fromBase64(String(data64));
    // Every field Q-Assets writes, and nothing else.
    expect(Object.keys(pkg).sort()).toEqual(
      [
        'version',
        'type',
        'createdAt',
        'packageIdentifier',
        'transferName',
        'amount',
        'note',
        'transferor',
        'transferee',
        'sellerSignedTransaction',
        'reencryptedResources',
      ].sort()
    );
    expect(pkg).toMatchObject({
      version: 1,
      type: 'qassets-nba-transfer',
      createdAt: NOW,
      packageIdentifier: request.identifier,
      transferName: 'spare',
      amount: 2.5,
      transferor: { address: GIVER, name: 'Giver', publicKey: GIVER_KEY },
      transferee: { address: TAKER, name: 'Taker', publicKey: TAKER_KEY },
      reencryptedResources: [],
    });
    expect(pkg.sellerSignedTransaction).toBe(
      sign(String(signRequest.unsignedBytes))
    );
  });

  it('publishes nothing when Hub signs nothing, or something else', async () => {
    mockQortalRequest('SIGN_TRANSACTION', () => {
      throw new Error('User declined request');
    });
    mockQortalRequest('PUBLISH_QDN_RESOURCE', { signature: 'pub' });
    expect(
      await giveName({ name: 'spare', amount: 2.5, giver, recipient })
    ).toEqual({
      kind: 'failed',
      step: 'sign',
      message: 'User declined request',
    });
    mockQortalRequest('SIGN_TRANSACTION', () => signedSale('spare', 9));
    expect(
      (await giveName({ name: 'spare', amount: 2.5, giver, recipient })).kind
    ).toBe('failed');
    expect(qortalCallsFor('PUBLISH_QDN_RESOURCE')).toEqual([]);
  });

  it('says when the publish is refused', async () => {
    mockQortalRequest('SIGN_TRANSACTION', (request) =>
      sign(String(request.unsignedBytes))
    );
    mockQortalRequest('PUBLISH_QDN_RESOURCE', () => {
      throw new Error('Insufficient balance');
    });
    expect(
      await giveName({ name: 'spare', amount: 2.5, giver, recipient })
    ).toEqual({
      kind: 'failed',
      step: 'publish',
      message: 'Insufficient balance',
    });
  });
});

describe('finding the recipient', () => {
  it('reads a name or an address, with the public key to encrypt for', async () => {
    mockFetchRoute('/names/Taker', { name: 'Taker', owner: TAKER });
    mockFetchRoute('/names/primary', { name: 'Taker' });
    mockFetchRoute(`/addresses/${TAKER}`, {
      address: TAKER,
      publicKey: TAKER_KEY,
    });
    expect(await lookupRecipient(' Taker ')).toEqual({
      kind: 'found',
      recipient: { address: TAKER, name: 'Taker', publicKey: TAKER_KEY },
    });
    expect(await lookupRecipient(TAKER)).toEqual({
      kind: 'found',
      recipient: { address: TAKER, name: 'Taker', publicKey: TAKER_KEY },
    });
  });

  it('says when nobody has the name, or the account has no key yet', async () => {
    mockFetchRoute('/names/', { error: 401, message: 'name unknown' });
    mockFetchRoute('/names/primary', {});
    mockFetchRoute(`/addresses/${OTHER}`, { address: OTHER, publicKey: null });
    mockFetchRoute(
      `/addresses/${GIVER}`,
      () =>
        new Response(
          JSON.stringify({ error: 124, message: 'address unknown' }),
          { status: 400 }
        )
    );
    expect(await lookupRecipient('nobody')).toEqual({ kind: 'unknown' });
    mockFetchRoute('/names/busy', () => new Response('', { status: 503 }));
    expect(await lookupRecipient('busy')).toEqual({ kind: 'error' });
    expect(await lookupRecipient(GIVER)).toEqual({ kind: 'unknown' });
    expect(await lookupRecipient(OTHER)).toEqual({
      kind: 'found',
      recipient: { address: OTHER, name: null, publicKey: null },
    });
  });
});

describe("reading an account's gifts", () => {
  const forMe = giftPackage('spare', 2.5);
  const fromMe = giftPackage('extra', 1, {
    packageIdentifier: 'nba-transfer-qrexxxx-qsoxxxx-20261219-extra1',
    transferor: { address: TAKER, name: 'Taker', publicKey: GIVER_KEY },
    transferee: { address: OTHER, name: null, publicKey: TAKER_KEY },
  });
  // Made to look like the giver's, published under someone else's name.
  const forged = giftPackage('forged', 1, {
    packageIdentifier: 'nba-transfer-qgixxxx-qrexxxx-20261219-forged',
  });
  const packages: Record<string, GiftPackage> = {
    'nba-transfer-qgixxxx-qrexxxx-20261219-spare': forMe,
    'nba-transfer-qrexxxx-qsoxxxx-20261219-extra1': fromMe,
    'nba-transfer-qgixxxx-qrexxxx-20261219-forged': forged,
  };

  beforeEach(() => {
    mockFetchRoute('/arbitrary/resources/search', [
      {
        name: 'Giver',
        identifier: 'nba-transfer-qgixxxx-qrexxxx-20261219-spare',
        size: 1300,
        created: NOW,
      },
      {
        name: 'Taker',
        identifier: 'nba-transfer-qrexxxx-qsoxxxx-20261219-extra1',
        size: 1300,
        created: NOW - 1,
      },
      {
        name: 'Mallory',
        identifier: 'nba-transfer-qgixxxx-qrexxxx-20261219-forged',
        size: 1300,
        created: NOW - 2,
      },
      // Withdrawn in Q-Assets.
      {
        name: 'Giver',
        identifier: 'nba-transfer-qgixxxx-qrexxxx-20261218-gone00',
        size: 1,
        created: NOW - 3,
      },
      // Between two other accounts.
      {
        name: 'Else',
        identifier: 'nba-transfer-qsoxxxx-qgixxxx-20261219-theirs',
        size: 1300,
        created: NOW - 4,
      },
    ]);
    mockFetchRoute('/names/Giver', { name: 'Giver', owner: GIVER });
    mockFetchRoute('/names/Taker', { name: 'Taker', owner: TAKER });
    mockFetchRoute('/names/Mallory', { name: 'Mallory', owner: OTHER });
    mockQortalRequest(
      'FETCH_QDN_RESOURCE',
      (request) => `enc:${String(request.identifier)}`
    );
    mockQortalRequest('DECRYPT_DATA', (request) =>
      toBase64(packages[String(request.encryptedData).slice(4)])
    );
  });

  it('opens only packages naming the address, and keeps those from their giver', async () => {
    const { incoming, outgoing } = await loadGifts(TAKER);
    expect(incoming.map((g) => g.pkg.transferName)).toEqual(['spare']);
    expect(outgoing.map((g) => g.pkg.transferName)).toEqual(['extra']);
    expect(
      qortalCallsFor('FETCH_QDN_RESOURCE').map((call) => call.identifier)
    ).toEqual([
      'nba-transfer-qgixxxx-qrexxxx-20261219-spare',
      'nba-transfer-qrexxxx-qsoxxxx-20261219-extra1',
      'nba-transfer-qgixxxx-qrexxxx-20261219-forged',
    ]);
    // A package is opened once a session.
    await loadGifts(TAKER);
    expect(qortalCallsFor('FETCH_QDN_RESOURCE')).toHaveLength(3);
    // Whatever others publish for other accounts, it can't crowd these out.
    expect(fetchCallsFor('/arbitrary/resources/search')[0]).toBe(
      '/arbitrary/resources/search?mode=ALL&service=DOCUMENT_PRIVATE&identifier=-qrexxxx-&includemetadata=false&reverse=true&limit=100&offset=0'
    );
  });

  const namesOf = async () =>
    (await loadGifts(TAKER)).incoming.map((g) => g.pkg.transferName);

  it('says which offer of a name can still be taken', async () => {
    vi.useFakeTimers({ now: NOW + 1_000 });
    try {
      const { outgoing } = await loadGifts(TAKER);
      const offered = async () =>
        (await fetchOpenOffer('extra', TAKER))?.pkg.transferName ?? null;
      mockSale(null, outgoing[0]);
      expect(await offered()).toBe('extra');
      expect(await fetchOpenOffer('spare', TAKER)).toBeNull();
      // Core still takes its sale in the last minutes of its day.
      vi.setSystemTime(NOW + TX_EXPIRY_MS - 1);
      expect(await offered()).toBe('extra');
      vi.setSystemTime(NOW + TX_EXPIRY_MS);
      expect(await offered()).toBeNull();
      // Not once a block had it.
      vi.setSystemTime(NOW + 1_000);
      mockSale(() => new Response('busy', { status: 503 }), outgoing[0]);
      await expect(offered()).rejects.toThrow();
      mockSale(200, outgoing[0]);
      expect(await offered()).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it("opens one later that couldn't be opened, without holding up the others", async () => {
    const fetch = vi.fn();
    mockQortalRequest('FETCH_QDN_RESOURCE', (request) => {
      if (String(request.identifier).endsWith('-spare')) return fetch();
      return `enc:${String(request.identifier)}`;
    });
    vi.useFakeTimers();
    try {
      // The node has the row, and is still getting the file.
      fetch.mockRejectedValueOnce('The request timed out');
      expect(await namesOf()).toEqual([]);
      await vi.advanceTimersByTimeAsync(60_000);
      let arrives: (file: string) => void = () => {};
      fetch.mockReturnValueOnce(
        new Promise<string>((resolve) => {
          arrives = resolve;
        })
      );
      const slow = loadGifts(TAKER);
      await vi.advanceTimersByTimeAsync(10_000);
      expect((await slow).incoming).toEqual([]);
      expect((await slow).outgoing).toHaveLength(1);
      arrives('enc:nba-transfer-qgixxxx-qrexxxx-20261219-spare');
      await vi.advanceTimersByTimeAsync(100);
    } finally {
      vi.useRealTimers();
    }
    expect(await namesOf()).toEqual(['spare']);
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  describe('when strangers publish for it as well', () => {
    const HOUR = 3_600_000;
    const mine = 'nba-transfer-qrexxxx-qsoxxxx-20261219-extra1';
    const row = (name: string, identifier: string, created = NOW) => ({
      name,
      identifier,
      size: 1300,
      created,
    });
    const stranger = (i: number) =>
      row('Mallory', `nba-transfer-qsoxxxx-qrexxxx-20261219-junk${i}`, NOW + i);
    const junk = (count: number) =>
      Array.from({ length: count }, (_, i) => stranger(i));
    const asked = (part: string) =>
      qortalCallsFor('FETCH_QDN_RESOURCE').filter((call) =>
        String(call.identifier).includes(part)
      ).length;

    it('reads its own at once, though no node has the files of the others', async () => {
      let giveUp = () => {};
      const never = new Promise<string>((_resolve, reject) => {
        giveUp = () => reject('The request timed out');
      });
      mockFetchRoute('/arbitrary/resources/search', [
        ...junk(20),
        row('Taker', mine),
      ]);
      mockQortalRequest('FETCH_QDN_RESOURCE', (request) =>
        String(request.identifier).includes('junk')
          ? never
          : `enc:${String(request.identifier)}`
      );
      vi.useFakeTimers();
      try {
        const read = loadGifts(TAKER);
        await vi.advanceTimersByTimeAsync(10_000);
        const { outgoing, unopened } = await read;
        expect(outgoing.map((g) => g.pkg.transferName)).toEqual(['extra']);
        expect(unopened).toEqual([]);
        // What else the app asks the node for isn't held up either.
        expect(asked('junk')).toBe(2);
      } finally {
        giveUp();
        await vi.advanceTimersByTimeAsync(10);
        vi.useRealTimers();
      }
    });

    it("tries one it can't get less and less often", async () => {
      mockFetchRoute('/arbitrary/resources/search', junk(1));
      mockQortalRequest('FETCH_QDN_RESOURCE', () => {
        throw 'The request timed out';
      });
      vi.useFakeTimers();
      try {
        const triedAt: number[] = [];
        for (let minute = 0; minute < 40; minute++) {
          const before = asked('junk');
          await loadGifts(TAKER);
          if (asked('junk') > before) triedAt.push(minute);
          await vi.advanceTimersByTimeAsync(60_000);
        }
        expect(triedAt).toEqual([0, 1, 3, 7, 15, 31]);
      } finally {
        vi.useRealTimers();
      }
    });

    it("doesn't fetch one far bigger than an offer", async () => {
      mockFetchRoute('/arbitrary/resources/search', [
        { ...stranger(1), size: 50_000_000 },
        row('Taker', mine),
      ]);
      expect((await loadGifts(TAKER)).outgoing).toHaveLength(1);
      expect(asked('junk')).toBe(0);
    });

    it('drops an offer whose sale is dated ahead: it would never run out', async () => {
      const read = (ahead: number) =>
        giftFromPackage(
          ROW,
          giftPackage('spare', 1, { createdAt: ROW.created + ahead })
        );
      expect(read(HOUR)).not.toBeNull();
      expect(read(HOUR + 1)).toBeNull();
      // Published again since.
      expect(
        giftFromPackage(
          { ...ROW, updated: NOW + 5 * HOUR },
          giftPackage('spare', 1, { createdAt: NOW + 5 * HOUR })
        )
      ).not.toBeNull();
    });
  });

  it('finds every gift of an account that got many', async () => {
    const names = Array.from({ length: 45 }, (_, i) => `name${i}`);
    for (const name of names)
      packages[`nba-transfer-qgixxxx-qrexxxx-20261219-${name}`] = giftPackage(
        name,
        1
      );
    mockFetchRoute(
      '/arbitrary/resources/search',
      names.map((name) => ({
        name: 'Giver',
        identifier: `nba-transfer-qgixxxx-qrexxxx-20261219-${name}`,
        size: 1300,
        created: NOW,
      }))
    );
    expect(await namesOf()).toEqual(names);
  });

  it("isn't misled by a copy somebody else published", async () => {
    packages['nba-transfer-qgixxxx-qrexxxx-20261219-copied'] = forMe;
    mockFetchRoute('/arbitrary/resources/search', [
      {
        name: 'Mallory',
        identifier: 'nba-transfer-qgixxxx-qrexxxx-20261219-copied',
        size: 1300,
        created: NOW + 1,
      },
      {
        name: 'Giver',
        identifier: 'nba-transfer-qgixxxx-qrexxxx-20261219-spare',
        size: 1300,
        created: NOW,
      },
    ]);
    expect(await namesOf()).toEqual(['spare']);
  });

  describe('by who published it', () => {
    const SPARE = 'nba-transfer-qgixxxx-qrexxxx-20261219-spare';
    const row = (name: string, by: string, identifier = SPARE) => ({
      name,
      identifier,
      latestSignature: publishedBy(by),
      size: 1300,
      created: NOW,
    });
    beforeEach(() => {
      mockPublishes();
      mockFetchRoute('/names/', { error: 401, message: 'name unknown' });
    });

    it("stays the giver's after they renamed or sold the name", async () => {
      mockFetchRoute('/arbitrary/resources/search', [row('Giver', GIVER)]);
      expect(await namesOf()).toEqual(['spare']);
      mockFetchRoute('/names/Giver', { name: 'Giver', owner: OTHER });
      expect(await namesOf()).toEqual(['spare']);
    });

    it("isn't the giver's when somebody else had the name before them", async () => {
      mockFetchRoute('/names/Giver', { name: 'Giver', owner: GIVER });
      mockFetchRoute('/arbitrary/resources/search', [row('Giver', OTHER)]);
      expect(await namesOf()).toEqual([]);
    });

    it("isn't hidden by an offer that carries its identifier", async () => {
      mockFetchRoute('/names/Giver', { name: 'Giver', owner: GIVER });
      mockFetchRoute('/names/Mallory', { name: 'Mallory', owner: OTHER });
      const bait = 'nba-transfer-qsoxxxx-qrexxxx-20261219-bait00';
      packages[bait] = giftPackage('bait', 50, {
        packageIdentifier: SPARE,
        transferor: { address: OTHER, name: 'Mallory' },
      });
      mockFetchRoute('/arbitrary/resources/search', [
        row('Mallory', OTHER, bait),
        row('Giver', GIVER),
      ]);
      expect(await namesOf()).toEqual(['bait', 'spare']);
    });

    it("is read though the node doesn't know a stranger's transaction", async () => {
      mockFetchRoute('/names/Mallory', { name: 'Mallory', owner: OTHER });
      const lost = row(
        'Mallory',
        OTHER,
        'nba-transfer-qgixxxx-qrexxxx-20261219-forged'
      );
      mockFetchRoute('/arbitrary/resources/search', [
        { ...lost, latestSignature: 'lost' },
        row('Giver', GIVER),
      ]);
      const answer = (status: number, error: number) =>
        mockFetchRoute(
          '/transactions/signature/lost',
          () => new Response(JSON.stringify({ error }), { status })
        );
      answer(404, 311);
      expect(await namesOf()).toEqual(['spare']);
      // While it can't say, nothing is known.
      answer(500, 1);
      await expect(loadGifts(TAKER)).rejects.toThrow();
    });

    it('is read whatever the name it is published under', async () => {
      // Core answers this path with the names for sale.
      mockFetchRoute('/names/forsale', []);
      mockFetchRoute('/arbitrary/resources/search', [
        row('forsale', OTHER, 'nba-transfer-qgixxxx-qrexxxx-20261219-forged'),
        row('Giver', GIVER),
      ]);
      expect(await namesOf()).toEqual(['spare']);
    });
  });

  it("doesn't take the node's error for no gifts", async () => {
    mockFetchRoute('/arbitrary/resources/search', {
      error: 1,
      message: 'busy',
    });
    await expect(loadGifts(TAKER)).rejects.toThrow();
  });

  it("drops no gift because the node couldn't say whose it is", async () => {
    mockFetchRoute('/names/Giver', () => new Response('', { status: 503 }));
    await expect(loadGifts(TAKER)).rejects.toThrow();
  });
});

describe("the recipient's side", () => {
  let processed: string[];
  let listedAt: number | null;

  beforeEach(() => {
    processed = [];
    listedAt = null;
    mockFetchRoute('/names/spare', () =>
      listedAt === null
        ? { name: 'spare', owner: GIVER, isForSale: false }
        : {
            name: 'spare',
            owner: GIVER,
            isForSale: true,
            salePrice: String(listedAt),
          }
    );
    mockFetchRoute(`/addresses/${GIVER}`, {
      address: GIVER,
      publicKey: GIVER_KEY,
    });
    mockFetchRoute('/transactions/unitfee', '1000000');
    mockFetchRoute(`/addresses/balance/${TAKER}`, '2.51');
    mockFetchRoute(`/addresses/balance/${GIVER}`, '0.01');
    mockFetchRoute(`/names/primary/${TAKER}`, { owner: TAKER });
    mockFetchRoute(`/names/primary/${GIVER}`, { name: 'Giver' });
    mockFetchRoute('/transactions/unconfirmed', []);
    mockFetchRoute('/transactions/process', (_url, init) => {
      processed.push(String(init?.body));
      listedAt = 2.5;
      return { type: 'SELL_NAME' };
    });
    mockSale(null);
  });

  async function run(
    g = gift(),
    extra: Partial<Parameters<typeof listGift>[0]> = {}
  ) {
    const steps: ListStep[] = [];
    const result = await listGift({
      gift: g,
      buyer: { address: TAKER, publicKey: TAKER_KEY },
      onStep: (step) => steps.push(step),
      now: () => NOW,
      sleep: async () => {},
      ...extra,
    });
    return { result, steps };
  }

  it("sends the giver's signed sale and waits for it to be on sale", async () => {
    const { result, steps } = await run();
    expect(result).toEqual({ kind: 'listed' });
    expect(steps).toEqual(['checking', 'listing', 'waiting']);
    expect(processed).toEqual([gift().pkg.sellerSignedTransaction]);
  });

  it('goes straight to buying when it is already on sale at the price', async () => {
    mockSale(200);
    listedAt = 2.5;
    expect((await run()).result).toEqual({ kind: 'listed' });
    expect(processed).toEqual([]);
  });

  it("doesn't wait for a sale that a block had before", async () => {
    mockSale(200);
    expect((await run()).result).toEqual({ kind: 'failed', reason: 'expired' });
    resetGiftCaches();
    mockSale(() => new Response('busy', { status: 503 }));
    expect((await run()).result).toEqual({ kind: 'failed', reason: 'node' });
    expect(processed).toEqual([]);
  });

  it("puts nothing on sale that can't end with the purchase", async () => {
    const cases: Array<[() => void, string]> = [
      [() => (listedAt = 9), 'other_price'],
      [
        () => mockFetchRoute('/names/spare', { name: 'spare', owner: OTHER }),
        'changed_hands',
      ],
      [() => mockFetchRoute(`/addresses/balance/${TAKER}`, '2.5'), 'short'],
      [
        () => mockFetchRoute(`/addresses/balance/${GIVER}`, '0.009'),
        'giver_fee',
      ],
      [
        () =>
          mockFetchRoute(`/addresses/${GIVER}`, {
            address: GIVER,
            publicKey: TAKER_KEY,
          }),
        'not_owner',
      ],
      [
        () =>
          mockFetchRoute('/names/spare', {
            error: 401,
            message: 'name unknown',
          }),
        'changed_hands',
      ],
      [
        () =>
          mockFetchRoute(
            '/names/spare',
            () => new Response('', { status: 503 })
          ),
        'node',
      ],
    ];
    for (const [arrange, reason] of cases) {
      arrange();
      expect((await run()).result).toEqual({ kind: 'failed', reason });
      listedAt = null;
      mockFetchRoute('/names/spare', () =>
        listedAt === null
          ? { name: 'spare', owner: GIVER, isForSale: false }
          : {
              name: 'spare',
              owner: GIVER,
              isForSale: true,
              salePrice: String(listedAt),
            }
      );
      mockFetchRoute(`/addresses/balance/${TAKER}`, '2.51');
      mockFetchRoute(`/addresses/balance/${GIVER}`, '0.01');
      mockFetchRoute(`/addresses/${GIVER}`, {
        address: GIVER,
        publicKey: GIVER_KEY,
      });
    }
    const late = gift();
    expect((await run(late, { now: () => late.until })).result).toEqual({
      kind: 'failed',
      reason: 'expired',
    });
    expect(processed).toEqual([]);
  });

  // Core sells a primary name only while its owner has no other.
  describe("when it is the giver's primary name", () => {
    const giverOwns = (...names: string[]) =>
      mockFetchRoute(
        `/names/address/${GIVER}`,
        names.map((name) => ({ name, owner: GIVER }))
      );
    beforeEach(() =>
      mockFetchRoute(`/names/primary/${GIVER}`, { name: 'spare' })
    );

    it('is sold as their only one', async () => {
      giverOwns('spare');
      expect((await run()).result).toEqual({ kind: 'listed' });
      expect(processed).toHaveLength(1);
    });

    it('waits once they own another', async () => {
      giverOwns('spare', 'newer');
      expect((await run()).result).toEqual({
        kind: 'failed',
        reason: 'primary_locked',
      });
      expect(processed).toEqual([]);
    });

    it("isn't sent while the node can't say", async () => {
      mockFetchRoute(
        `/names/address/${GIVER}`,
        () => new Response('busy', { status: 503 })
      );
      expect((await run()).result).toEqual({ kind: 'failed', reason: 'node' });
      expect(processed).toEqual([]);
    });
  });

  describe('while something of the buyer waits for a block', () => {
    let waiting: object[];
    beforeEach(() => {
      waiting = [];
      mockFetchRoute('/transactions/unconfirmed', ({ searchParams }) =>
        searchParams.get('creator') === TAKER_KEY ? waiting : []
      );
      mockFetchRoute(`/names/primary/${TAKER}`, {
        owner: TAKER,
        name: 'Taker',
      });
      mockFetchRoute('/names/Taker', {
        name: 'Taker',
        owner: TAKER,
        isForSale: false,
      });
    });

    it.each(['BUY_NAME', 'PAYMENT'])(
      'counts what a %s takes from their QORT',
      async (type) => {
        mockFetchRoute(`/addresses/balance/${TAKER}`, '6');
        waiting = [{ type, amount: '3.48000000', fee: '0.01000000' }];
        expect((await run()).result).toEqual({ kind: 'listed' });
        listedAt = null;
        processed = [];
        waiting = [{ type, amount: '3.49000000', fee: '0.01000000' }];
        expect((await run()).result).toEqual({
          kind: 'failed',
          reason: 'short',
        });
        expect(processed).toEqual([]);
      }
    );

    it('takes a price they asked for nothing they spend', async () => {
      waiting = [
        { type: 'SELL_NAME', name: 'other', amount: '900', fee: '0.00000000' },
      ];
      expect((await run()).result).toEqual({ kind: 'listed' });
    });

    it('waits while their primary name is for sale: Core refuses the purchase', async () => {
      const refused = { kind: 'failed', reason: 'primary_for_sale' };
      waiting = [
        { type: 'SELL_NAME', name: 'Taker', amount: '900', fee: '0.00000000' },
      ];
      expect((await run()).result).toEqual(refused);
      waiting = [];
      mockFetchRoute('/names/Taker', {
        name: 'Taker',
        owner: TAKER,
        isForSale: true,
        salePrice: '900',
      });
      expect((await run()).result).toEqual(refused);
      expect(processed).toEqual([]);
    });

    it.each([
      '/transactions/signature/',
      '/names/spare',
      `/addresses/${GIVER}`,
      '/transactions/unitfee',
      `/addresses/balance/${TAKER}`,
      `/addresses/balance/${GIVER}`,
      '/transactions/unconfirmed',
      '/names/primary/',
      '/names/Taker',
    ])("sends nothing when the node can't say: %s", async (path) => {
      mockFetchRoute(path, () => new Response('', { status: 503 }));
      expect((await run()).result).toEqual({ kind: 'failed', reason: 'node' });
      expect(processed).toEqual([]);
    });
  });

  it('says what Core refused, and goes on when it was sent before', async () => {
    mockFetchRoute(
      '/transactions/process',
      () =>
        new Response(
          JSON.stringify({
            error: 1203,
            message: 'transaction invalid: NAME_ALREADY_FOR_SALE',
          }),
          { status: 400 }
        )
    );
    expect((await run()).result).toEqual({
      kind: 'failed',
      reason: 'refused',
      detail: 'transaction invalid: NAME_ALREADY_FOR_SALE',
    });
    mockFetchRoute('/transactions/process', () => {
      listedAt = 2.5;
      return new Response(
        '{"error":1203,"message":"transaction invalid: TRANSACTION_ALREADY_EXISTS"}',
        { status: 400 }
      );
    });
    expect((await run()).result).toEqual({ kind: 'listed' });
  });

  it('stops when someone else buys it first, or the block is late', async () => {
    mockFetchRoute('/transactions/process', () => {
      mockFetchRoute('/names/spare', { name: 'spare', owner: OTHER });
      return {};
    });
    expect((await run()).result).toEqual({
      kind: 'failed',
      reason: 'bought_first',
    });

    mockFetchRoute('/names/spare', {
      name: 'spare',
      owner: GIVER,
      isForSale: false,
    });
    mockFetchRoute('/transactions/process', {});
    let clock = NOW;
    let naps = 0;
    const { result } = await run(gift(), {
      now: () => clock,
      sleep: async (ms) => {
        naps++;
        clock += ms;
      },
    });
    expect(result).toEqual({ kind: 'failed', reason: 'slow' });
    expect(naps).toBe(150);
  });

  it('stops when the dialog closes', async () => {
    let alive = true;
    mockFetchRoute('/transactions/process', () => {
      alive = false;
      return {};
    });
    expect((await run(gift(), { isAlive: () => alive })).result).toEqual({
      kind: 'stopped',
    });
  });
});
