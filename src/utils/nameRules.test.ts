import { describe, expect, it } from 'vitest';
import {
  looksLikeAddress,
  nameByteLength,
  nameProblem,
  normalizeName,
} from './nameRules';

describe('name rules', () => {
  it('counts UTF-8 bytes, as Core does', () => {
    expect(nameByteLength('abc')).toBe(3);
    expect(nameByteLength('é')).toBe(2);
    expect(nameByteLength('中')).toBe(3);
    expect(nameByteLength('\u{1F600}')).toBe(4);
  });

  it('applies the 3 to 40 byte limits', () => {
    expect(nameProblem('ab')).toBe('short');
    expect(nameProblem('中')).toBeNull();
    expect(nameProblem('x'.repeat(40))).toBeNull();
    expect(nameProblem('x'.repeat(41))).toBe('long');
    expect(nameProblem('é'.repeat(20))).toBeNull();
    expect(nameProblem('é'.repeat(21))).toBe('long');
    expect(nameProblem('')).toBeNull();
  });

  it("normalizes like Core's Unicode.normalize", () => {
    expect(normalizeName('Tester  Hub')).toBe('Tester Hub');
    expect(normalizeName(' lead')).toBe('lead');
    expect(normalizeName('Ｑ-Shop')).toBe('Q-Shop');
    expect(normalizeName('a​b c')).toBe('ab c');
    expect(normalizeName('ﬁsh')).toBe('fish');
    expect(normalizeName('ok　name')).toBe('ok name');
    expect(normalizeName('a\u0085b')).toBe('a b');
  });

  it('flags a name Core would refuse as not normalized', () => {
    expect(nameProblem('Tester Hub')).toBeNull();
    expect(nameProblem('Tester  Hub')).toBe('form');
    expect(nameProblem('Ｑ-Shop')).toBe('form');
    expect(nameProblem('a​bc')).toBe('form');
  });

  it('spots names shaped like an address', () => {
    expect(looksLikeAddress('QZGLwjvRhNtd2PLx5UCzKipq7gRM4uGxT6')).toBe(true);
    expect(looksLikeAddress('AZGLwjvRhNtd2PLx5UCzKipq7gRM4uGxT6')).toBe(true);
    expect(looksLikeAddress('QZGLwjvRhNtd2PLx5UCzKipq7gRM4uGxT')).toBe(false);
    expect(looksLikeAddress('Q0GLwjvRhNtd2PLx5UCzKipq7gRM4uGxT6')).toBe(false);
    expect(looksLikeAddress('Names')).toBe(false);
  });
});
