import { describe, expect, it } from 'vitest';
import { base58Decode, base58Encode } from './base58';

describe('base58', () => {
  it('reads and writes the encoding Qortal uses for keys', () => {
    // A public key as Core shows it, and its 32 bytes.
    const key = 'BSqxnKQCFrNxhcJs5JiCj2jUW4A8xXvuvycdsKvojAho';
    const bytes = base58Decode(key);
    expect(bytes).toHaveLength(32);
    expect(base58Encode(bytes!)).toBe(key);
  });

  it('keeps leading zero bytes as leading 1s', () => {
    expect(base58Encode(new Uint8Array([0, 0, 1]))).toBe('112');
    expect(base58Decode('112')).toEqual(new Uint8Array([0, 0, 1]));
    expect(base58Encode(new Uint8Array())).toBe('');
    expect(base58Decode('')).toEqual(new Uint8Array());
  });

  it('refuses a text too long to be a transaction', () => {
    // It would take minutes for a megabyte, and nothing else runs meanwhile.
    expect(base58Decode('z'.repeat(1_000))).not.toBeNull();
    expect(base58Decode('z'.repeat(1_001))).toBeNull();
  });

  it('refuses text with letters base58 leaves out', () => {
    for (const text of ['0abc', 'OI', 'l1', 'ab c']) {
      expect(base58Decode(text)).toBeNull();
    }
  });
});
