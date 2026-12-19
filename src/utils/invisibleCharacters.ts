/**
 * Names that hide invisible characters.
 *
 * Impostors register someone's name with an invisible character added (most
 * often U+2800 BRAILLE PATTERN BLANK), so it looks the same as the real one.
 * Qortal Hub strikes such names through in red wherever it shows them, and
 * Names does the same (NameText).
 *
 * The check is Qortal Hub's (src/utils/hasInvisibleCharacters.ts): the same
 * characters after the same NFKC step, so both flag the same names. Only
 * ever test names with it: formatted dates and numbers can hold direction
 * marks, which it also matches.
 */

// Matches invisible characters on purpose, combining ones among them.
const INVISIBLE_CHARACTERS_REGEX = new RegExp(
  // eslint-disable-next-line no-misleading-character-class
  String.raw`[\u00AD\u034F\u061C\u115F\u1160\u17B4\u17B5\u180B-\u180E\u2000-\u200F\u2028-\u202F\u205F-\u206F\u2800\u3164\uFEFF\uFFA0]`,
  'u'
);

export function hasInvisibleCharacters(str: string): boolean {
  return INVISIBLE_CHARACTERS_REGEX.test(str.normalize('NFKC'));
}

/**
 * The first character of a name that can be seen: skips whitespace and the
 * characters above, so U+2800 then "alice" gives "a", not a blank. Empty
 * when there is none.
 */
export function firstVisibleChar(name: string): string {
  for (const char of name) {
    if (/\s/u.test(char)) continue;
    if (INVISIBLE_CHARACTERS_REGEX.test(char.normalize('NFKC'))) continue;
    return char;
  }
  return '';
}
