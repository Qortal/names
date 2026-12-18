/**
 * Core's rules for a new name (RegisterNameTransaction and
 * UpdateNameTransaction): 3 to 40 bytes in UTF-8, already in Core's
 * normalized form, and not a valid Qortal address.
 */
export const NAME_MIN_BYTES = 3;
export const NAME_MAX_BYTES = 40;

// Unicode.normalize in Core removes these before it collapses whitespace.
const ZERO_WIDTH = /\u200B|\u200C|\u200D|\u2060|\uFEFF/g;
// The characters Guava's CharMatcher.whitespace() matches, which Core trims
// and collapses into one space.
const CORE_WHITESPACE =
  /[\t\n\v\f\r \u0085\u00A0\u1680\u2000-\u200A\u2028\u2029\u202F\u205F\u3000]+/g;

/** Core's Unicode.normalize: NFKC, no zero-width characters, single spaces. */
export function normalizeName(input: string): string {
  return input
    .normalize('NFKC')
    .replace(ZERO_WIDTH, '')
    .replace(CORE_WHITESPACE, ' ')
    .replace(/^ | $/g, '');
}

export function nameByteLength(name: string): number {
  return new TextEncoder().encode(name).length;
}

export type NameProblem = 'short' | 'long' | 'form';

/** What Core would refuse about the name itself, without asking the node. */
export function nameProblem(name: string): NameProblem | null {
  if (!name) return null;
  const bytes = nameByteLength(name);
  if (bytes < NAME_MIN_BYTES) return 'short';
  if (bytes > NAME_MAX_BYTES) return 'long';
  if (name !== normalizeName(name)) return 'form';
  return null;
}

/** Shaped like a Qortal address: worth asking the node to validate it. */
export function looksLikeAddress(name: string): boolean {
  return /^[QA][1-9A-HJ-NP-Za-km-z]{33}$/.test(name);
}
