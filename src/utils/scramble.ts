/** Steps of the reveal, as Hub's account card plays it (35 ms each). */
export const SCRAMBLE_STEPS = 12;

/**
 * A text as it shows at `step` of being "decrypted" into view, the way Hub's
 * account card reveals an address: a growing part from the start is the
 * real text, and the rest cycles through the text's own characters. Spaces
 * stay spaces, and the last step is the text itself.
 */
export function scrambledText(
  text: string,
  step: number,
  steps = SCRAMBLE_STEPS
): string {
  const chars = Array.from(text);
  if (step >= steps - 1) return text;
  const pool = [...new Set(chars.filter((char) => char.trim() !== ''))];
  if (pool.length === 0) return text;
  const shown = Math.ceil(((Math.max(step, 0) + 1) / steps) * chars.length);
  return chars
    .map((char, i) =>
      i < shown || char.trim() === '' ? char : pool[(i + step) % pool.length]
    )
    .join('');
}
