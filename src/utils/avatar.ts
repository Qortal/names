import { AVATAR_IDENTIFIER } from '../api/names';

/** Where Core serves a name's avatar (THUMBNAIL `qortal_avatar`). */
export function avatarUrl(name: string, version = 0): string {
  const url = `/arbitrary/THUMBNAIL/${encodeURIComponent(name)}/${AVATAR_IDENTIFIER}`;
  // Any query string makes the browser load the image again after a publish.
  return version ? `${url}?forceUpdateState=${version}` : url;
}

/** The first character of a name, emoji included, for the letter avatar. */
export function nameInitial(name: string): string {
  return ([...name][0] ?? '').toUpperCase();
}
