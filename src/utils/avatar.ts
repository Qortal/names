import { AVATAR_IDENTIFIER } from '../api/names';
import { firstVisibleChar } from './invisibleCharacters';

/** Where Core serves a name's avatar (THUMBNAIL `qortal_avatar`). */
export function avatarUrl(name: string, version = 0): string {
  const url = `/arbitrary/THUMBNAIL/${encodeURIComponent(name)}/${AVATAR_IDENTIFIER}`;
  // Any query string makes the browser load the image again after a publish.
  return version ? `${url}?forceUpdateState=${version}` : url;
}

/**
 * The first character of a name that can be seen, emoji included, for the
 * letter avatar: a name that starts with an invisible character would
 * otherwise get a blank one.
 */
export function nameInitial(name: string): string {
  return (firstVisibleChar(name) || ([...name][0] ?? '')).toUpperCase();
}
