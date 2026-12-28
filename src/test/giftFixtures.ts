/**
 * Gifts for tests: two accounts, their keys, and packages whose signed sale
 * reads back as api/gifts.ts expects. Neutral test accounts only.
 */
import { giftFromPackage, type Gift, type GiftPackage } from '../api/gifts';
import { base58Decode, base58Encode } from '../utils/base58';
import { decodeSellName, encodeSellName, toAtomic } from '../utils/sellNameTx';
import { mockFetchRoute } from './setup';

export const GIVER = 'QGiverAddressxxxxxxxxxxxxxxxxxxxxx';
export const TAKER = 'QRecipientAddressxxxxxxxxxxxxxxxxx';
export const OTHER = 'QSomeoneE1sexxxxxxxxxxxxxxxxxxxxxx';
export const GIVER_KEY = base58Encode(new Uint8Array(32).fill(0x22));
export const TAKER_KEY = base58Encode(new Uint8Array(32).fill(0x33));
export const REFERENCE = base58Encode(new Uint8Array(64).fill(0x11));
export const NOW = Date.UTC(2026, 11, 19, 12);

export const toBase64 = (value: unknown) => {
  const bytes = new TextEncoder().encode(JSON.stringify(value));
  return btoa(String.fromCharCode(...bytes));
};

export const fromBase64 = (data: string) =>
  JSON.parse(
    new TextDecoder().decode(
      Uint8Array.from(atob(data), (c) => c.charCodeAt(0))
    )
  );

/** Hub's SIGN_TRANSACTION: the bytes, with a signature of their own after them. */
export const sign = (unsigned: string) => {
  const bytes = base58Decode(unsigned)!;
  const signature = new Uint8Array(64).fill(7);
  bytes.forEach((byte, i) => {
    signature[i % 64] = signature[i % 64] * 31 + byte;
  });
  return base58Encode(new Uint8Array([...bytes, ...signature]));
};

/** The signature of a signed sale, as Core names it by. */
export const signatureOf = (signed: string) =>
  base58Encode(decodeSellName(base58Decode(signed)!)!.signature!);

/** The node's answer for signed sales: a block has them all, or it knows none. */
export const mockSales = (used: boolean) =>
  mockFetchRoute('/transactions/signature/', () =>
    used
      ? { creatorAddress: GIVER, blockHeight: 100 }
      : new Response('{"error":311}', { status: 404 })
  );

export function signedSale(name: string, amount: number, timestamp = NOW) {
  return sign(
    base58Encode(
      encodeSellName({
        timestamp,
        txGroupId: 0,
        reference: base58Decode(REFERENCE)!,
        ownerPublicKey: base58Decode(GIVER_KEY)!,
        name,
        amount: toAtomic(amount),
        fee: 1_000_000n,
      })
    )
  );
}

export function giftPackage(
  name: string,
  amount: number,
  overrides: Partial<GiftPackage> = {}
): GiftPackage {
  return {
    version: 1,
    type: 'qassets-nba-transfer',
    createdAt: NOW,
    packageIdentifier: `nba-transfer-qgixxxx-qrexxxx-20261219-${name}`,
    transferName: name,
    amount,
    note: null,
    transferor: { address: GIVER, name: 'Giver', publicKey: GIVER_KEY },
    transferee: { address: TAKER, name: 'Taker', publicKey: TAKER_KEY },
    sellerSignedTransaction: signedSale(name, amount, overrides.createdAt),
    reencryptedResources: [],
    ...overrides,
  };
}

const PUBLISH = 'publish-by-';
/** For a search row's `latestSignature`: published by this address. */
export const publishedBy = (address: string) => `${PUBLISH}${address}`;

/** The node's answers for those signatures. */
export function mockPublishes() {
  mockFetchRoute(`/transactions/signature/${PUBLISH}`, ({ pathname }) => ({
    type: 'ARBITRARY',
    creatorAddress: pathname.split(PUBLISH)[1],
    blockHeight: 100,
  }));
}

export const GIFT_ROW = {
  name: 'Giver',
  identifier: 'nba-transfer-qgixxxx-qrexxxx-20261219-spare',
  size: 1300,
  created: NOW,
};

export function makeGift(
  name = 'spare',
  amount = 2.5,
  overrides: Partial<GiftPackage> = {}
): Gift {
  const pkg = giftPackage(name, amount, overrides);
  return giftFromPackage({ ...GIFT_ROW, created: pkg.createdAt }, pkg)!;
}
