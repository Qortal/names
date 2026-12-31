import { useEffect, type RefObject } from 'react';

/** Where a "/" is typed rather than taken as the shortcut. */
const TYPING_OR_OPEN =
  'input, textarea, select, [contenteditable="true"], [role="dialog"], [role="menu"], [role="listbox"]';

/**
 * "/" puts the focus in the page's search, as on many sites, unless the
 * focus is in a field, a dialog or a menu.
 */
export function useSearchShortcut(ref: RefObject<HTMLInputElement | null>) {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== '/' || event.ctrlKey || event.metaKey || event.altKey)
        return;
      const target = event.target;
      if (target instanceof Element && target.closest(TYPING_OR_OPEN)) return;
      const input = ref.current;
      if (!input) return;
      event.preventDefault();
      input.focus();
      input.select();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [ref]);
}
