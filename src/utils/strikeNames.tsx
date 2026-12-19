import { Fragment, type ReactNode } from 'react';
import { NameText } from '../components/names/NameText';
import { hasInvisibleCharacters } from './invisibleCharacters';

const escapeRegExp = (text: string) =>
  text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * A translated sentence with names in it, each name that hides invisible
 * characters struck as NameText strikes it. A sentence without such a name
 * comes back as the same string. `names` are the values put in the
 * sentence: only those are looked for, never the dates or prices beside
 * them. A sentence that starts with a name has its first letter upper-cased
 * by the translation, so that form is looked for too.
 */
export function strikeNames(
  text: string,
  names: ReadonlyArray<string | null | undefined>
): ReactNode {
  const unsafe = names.filter(
    (name): name is string => Boolean(name) && hasInvisibleCharacters(name!)
  );
  if (unsafe.length === 0) return text;
  const forms = [
    ...new Set(
      unsafe.flatMap((name) => [
        name,
        name.charAt(0).toUpperCase() + name.slice(1),
      ])
    ),
  ].sort((a, b) => b.length - a.length);
  const parts = text.split(
    new RegExp(`(${forms.map(escapeRegExp).join('|')})`)
  );
  // split() puts each match at an odd index.
  return parts.map((part, index) =>
    index % 2 === 1 ? (
      <NameText key={index} name={part} />
    ) : (
      <Fragment key={index}>{part}</Fragment>
    )
  );
}
