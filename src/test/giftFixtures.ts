/**
 * Gifts for tests: two accounts, their keys, and packages whose signed sale
 * reads back as api/gifts.ts expects. Neutral test accounts only.
 */
import { giftFromPackage, type Gift, type GiftPackage } from '../api/gifts';
import { base58Decode, base58Encode } from '../utils/base58';
import { encodeSellName, toAtomic } from '../utils/sellNameTx';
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

/** Hub's SIGN_TRANSACTION: the bytes, with a signature after them. */
export const sign = (unsigned: string) =>
  base58Encode(
    new Uint8Array([...base58Decode(unsigned)!, ...new Uint8Array(64).fill(7)])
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
