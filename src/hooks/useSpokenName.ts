import { useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { hasInvisibleCharacters } from '../utils/invisibleCharacters';

/**
 * Text for an aria-label or other spoken text. An aria-label replaces the
 * content, so NameText's note for screen readers is lost there, and the
 * invisible character is not spoken: this adds the same note at the end
 * when one of `names` hides one. Without `names`, `text` is the name
 * itself. Any other text comes back as it is.
 */
export function useSpokenName(): (
  text: string,
  names?: ReadonlyArray<string | null | undefined>
) => string {
  const { t } = useTranslation(['core']);
  return useCallback(
    (text, names = [text]) =>
      names.some((name) => name && hasInvisibleCharacters(name))
        ? `${text}, ${t('core:names.hidden_characters_note')}`
        : text,
    [t]
  );
}
