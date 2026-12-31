import { describe, expect, it } from 'vitest';
import { SCRAMBLE_STEPS, scrambledText } from './scramble';

const ADDRESS = 'QXiHHZprervqeo5wv7cf1cHnD4MUU1onrq';

describe('scrambledText', () => {
  it('ends on the text itself', () => {
    expect(scrambledText(ADDRESS, SCRAMBLE_STEPS - 1)).toBe(ADDRESS);
    expect(scrambledText(ADDRESS, SCRAMBLE_STEPS + 5)).toBe(ADDRESS);
  });

  it('reveals more of the start at each step', () => {
    let revealed = 0;
    for (let step = 0; step < SCRAMBLE_STEPS - 1; step++) {
      const shown = scrambledText(ADDRESS, step);
      expect(shown).toHaveLength(ADDRESS.length);
      let same = 0;
      while (same < ADDRESS.length && shown[same] === ADDRESS[same]) same++;
      expect(same).toBeGreaterThanOrEqual(revealed);
      expect(shown).not.toBe(ADDRESS);
      revealed = same;
    }
  });

  it('fills the rest with the text’s own characters', () => {
    const shown = scrambledText(ADDRESS, 0);
    for (const char of shown) expect(ADDRESS).toContain(char);
  });

  it('keeps spaces and leaves an empty text alone', () => {
    expect(scrambledText('ab cd', 0)[2]).toBe(' ');
    expect(scrambledText('', 0)).toBe('');
    expect(scrambledText('   ', 0)).toBe('   ');
  });
});
