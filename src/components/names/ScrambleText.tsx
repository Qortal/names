import { useEffect, useState } from 'react';
import { useReducedMotion } from '../../hooks/useReducedMotion';
import { SCRAMBLE_STEPS, scrambledText } from '../../utils/scramble';

/**
 * Text that "decrypts" into view when it mounts, as Hub's account card
 * reveals an address; mount it again (a new key) to play it again. With
 * reduced motion it shows the text at once. Screen readers skip it: they
 * get the text from the element it sits in, never the scrambled steps.
 */
export function ScrambleText({
  text,
  speed = 35,
}: {
  text: string;
  speed?: number;
}) {
  const reduce = useReducedMotion();
  const [step, setStep] = useState(0);
  const done = reduce || step >= SCRAMBLE_STEPS - 1;

  useEffect(() => {
    if (done) return;
    const id = window.setTimeout(() => setStep((s) => s + 1), speed);
    return () => window.clearTimeout(id);
  }, [done, step, speed]);

  return <span aria-hidden>{done ? text : scrambledText(text, step)}</span>;
}
