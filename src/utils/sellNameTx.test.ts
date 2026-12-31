import { describe, expect, it } from 'vitest';
import { base58Decode, base58Encode } from './base58';
import {
  decodeSellName,
  encodeSellName,
  fromAtomic,
  isSignedCopy,
  toAtomic,
  type SellNameTx,
} from './sellNameTx';

const hex = (bytes: Uint8Array) =>
  [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');

const TX: SellNameTx = {
  timestamp: 1_797_000_000_000,
  txGroupId: 0,
  reference: new Uint8Array(64).fill(0x11),
  ownerPublicKey: new Uint8Array(32).fill(0x22),
  name: 'spare',
  amount: toAtomic(12.5),
  fee: toAtomic(0.01),
};

// A sale from the chain (block 2,833,906): Core's raw bytes, and the fields
// its /transactions/signature/<signature> answer gives for them.
const CHAIN_RAW =
  '111efYZ3E4ty9pj8nc5Y8jZYQkqGcAz4nWw99MfSDEgfKJAqasF9Z9wPKMFw3tpaP7XB5Tpx9yY2cptGAbEeHpyzfKukFpg7V2qsyBrLbq1chGt7LxJyjwdXUTybkBWTmryDFzBKgvWK51UTm944CJafqBeEnQk6BvenagCkHfTdwUVNQvJ1WwJap7J1FJsJRFc1VcN7j6QJTFWXqnsV5FjrHikrQ6RQD8uEeYwaLRxnRBRGCBsMy2acQfYP8PduAdUwdu1RxMhW5KQGkShwsk';
const CHAIN_JSON = {
  timestamp: 1797406208885,
  reference:
    '2wBZitMJXJp9VXwEuy13CKumy95rbfwjJ3SyfQTqfFfEJoWiiD188h99uZbJjuEQBxC4moGYTftA6ss2u3S8sRrj',
  signature:
    '42LQ2pZYa94dvyQKUXVaweDnm3RuK36uMmUZRdg9N35yiaab5qZ84qBxj1yg1VxcRBCvDyAmUnmQk4LT2Hws3QEi',
  ownerPublicKey: 'ARx4Pgkf6ZuGz4FafAgkzZ3fR5eQiQSb3YymJ2zAsp2W',
  name: 'Q-Website',
  amount: 0.2,
  fee: 0.01,
};

describe('SELL_NAME bytes', () => {
  it('are laid out as Core writes them', () => {
    const bytes = encodeSellName(TX);
    expect(bytes.length).toBe(137);
    // type 5, timestamp, txGroupId 0
    expect(hex(bytes.subarray(0, 16))).toBe('00000005000001a2658bf20000000000');
    expect(hex(bytes.subarray(16, 80))).toBe('11'.repeat(64));
    expect(hex(bytes.subarray(80, 112))).toBe('22'.repeat(32));
    // the name's byte length, then its UTF-8
    expect(hex(bytes.subarray(112, 121))).toBe('000000057370617265');
    // 12.5 QORT and the 0.01 fee, × 10^8
    expect(hex(bytes.subarray(121))).toBe('000000004a817c8000000000000f4240');
  });

  it('match a sale Core put in a block, byte for byte', () => {
    const raw = base58Decode(CHAIN_RAW)!;
    const tx = decodeSellName(raw)!;
    expect(tx.timestamp).toBe(CHAIN_JSON.timestamp);
    expect(tx.txGroupId).toBe(0);
    expect(base58Encode(tx.reference)).toBe(CHAIN_JSON.reference);
    expect(base58Encode(tx.ownerPublicKey)).toBe(CHAIN_JSON.ownerPublicKey);
    expect(tx.name).toBe(CHAIN_JSON.name);
    expect(tx.amount).toBe(toAtomic(CHAIN_JSON.amount));
    expect(tx.fee).toBe(toAtomic(CHAIN_JSON.fee));
    expect(base58Encode(tx.signature!)).toBe(CHAIN_JSON.signature);
    expect(base58Encode(encodeSellName(tx))).toBe(CHAIN_RAW);
    const { signature, ...unsigned } = tx;
    expect(signature).toBeDefined();
    expect(isSignedCopy(raw, encodeSellName(unsigned))).toBe(true);
    expect(isSignedCopy(raw, encodeSellName({ ...unsigned, fee: 2n }))).toBe(
      false
    );
  });

  it('read back as they were written, unsigned or signed', () => {
    expect(decodeSellName(encodeSellName(TX))).toEqual(TX);
    const signature = new Uint8Array(64).fill(7);
    const signed = encodeSellName({ ...TX, signature });
    expect(signed.length).toBe(137 + 64);
    expect(decodeSellName(signed)).toEqual({ ...TX, signature });
    // A name in any script is its UTF-8 bytes.
    expect(
      decodeSellName(encodeSellName({ ...TX, name: 'Ünïcode 名前' }))?.name
    ).toBe('Ünïcode 名前');
  });

  it("aren't read when they aren't one whole SELL_NAME", () => {
    const bytes = encodeSellName(TX);
    const other = bytes.slice();
    other[3] = 7; // BUY_NAME
    expect(decodeSellName(other)).toBeNull();
    expect(decodeSellName(bytes.subarray(0, bytes.length - 1))).toBeNull();
    expect(decodeSellName(new Uint8Array([...bytes, 0]))).toBeNull();
    expect(decodeSellName(new Uint8Array(20))).toBeNull();
    const badText = bytes.slice();
    badText[116] = 0xff;
    expect(decodeSellName(badText)).toBeNull();
    expect(() => encodeSellName({ ...TX, name: 'x'.repeat(41) })).toThrow();
    expect(() =>
      encodeSellName({ ...TX, reference: new Uint8Array(32) })
    ).toThrow();
  });

  it('count QORT exactly to 8 decimals', () => {
    expect(toAtomic(12.5)).toBe(1_250_000_000n);
    expect(toAtomic(0.00000001)).toBe(1n);
    expect(toAtomic(0.1 + 0.2)).toBe(30_000_000n);
    expect(toAtomic(10_000_000)).toBe(1_000_000_000_000_000n);
    expect(toAtomic(3)).toBe(300_000_000n);
    expect(fromAtomic(30_000_000n)).toBe(0.3);
    expect(() => toAtomic(-1)).toThrow();
    expect(() => toAtomic(Number.NaN)).toThrow();
  });
});
