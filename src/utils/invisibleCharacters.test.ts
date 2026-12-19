import { describe, expect, it } from 'vitest';
import { hasInvisibleCharacters } from './invisibleCharacters';

const char = (code: number) => String.fromCodePoint(code);

describe('hasInvisibleCharacters', () => {
  it('flags the characters impostors hide in a name', () => {
    for (const code of [
      0x2800, 0x200b, 0x200d, 0x200f, 0x2028, 0x2060, 0x3164, 0xfeff, 0x00ad,
      0x115f, 0xffa0,
    ]) {
      expect(
        hasInvisibleCharacters(`alice${char(code)}`),
        code.toString(16)
      ).toBe(true);
      expect(hasInvisibleCharacters(`${char(code)}alice`)).toBe(true);
    }
  });

  it('leaves ordinary names and addresses alone', () => {
    for (const name of [
      'alice',
      'Nora Nominator',
      'Zoë',
      '名前',
      '🐉 dragon',
      '$ARRR',
      'QbpZL12lh1mXhN5YqPmEq6G4h3ws4R2mDR',
    ]) {
      expect(hasInvisibleCharacters(name), name).toBe(false);
    }
  });

  it('normalizes first, as Qortal Hub does', () => {
    // These become a plain space, so Hub does not flag them either.
    for (const code of [0x00a0, 0x2002, 0x202f]) {
      expect(hasInvisibleCharacters(`alice${char(code)}bob`)).toBe(false);
    }
  });
});
