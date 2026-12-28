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

/** A picture as qapp-core's picker gives it. */
export interface PickedPicture {
  base64: string;
  /** The file's own name. */
  name: string;
}

/** The most Core takes for a THUMBNAIL, in bytes. */
export const MAX_AVATAR_BYTES = 500 * 1024;

/**
 * The picture as an image source. The picker keeps GIFs as they are and
 * turns other pictures into WebP.
 */
export function pictureSrc({ base64, name }: PickedPicture): string {
  const type = name.toLowerCase().endsWith('.gif') ? 'gif' : 'webp';
  return `data:image/${type};base64,${base64}`;
}

/**
 * Why a picked picture can't be the avatar, or null when it can. One the
 * browser can't read (HEIC, TIFF) comes from the picker as it was, and would
 * be a broken picture everywhere.
 */
export async function pictureProblem(
  picture: PickedPicture
): Promise<'too_big' | 'unreadable' | null> {
  if (atob(picture.base64).length > MAX_AVATAR_BYTES) return 'too_big';
  const image = new Image();
  image.src = pictureSrc(picture);
  try {
    await image.decode();
    return null;
  } catch {
    return 'unreadable';
  }
}
