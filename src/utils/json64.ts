/** UTF-8 JSON as base64, as QDN publishes take `data64`. */
export function jsonToBase64(value: unknown): string {
  const bytes = new TextEncoder().encode(JSON.stringify(value));
  let text = '';
  for (const byte of bytes) text += String.fromCharCode(byte);
  return btoa(text);
}

/** Base64 of UTF-8 JSON, parsed. Throws when it isn't. */
export function base64ToJson(data: string): unknown {
  const text = atob(data);
  const bytes = Uint8Array.from(text, (char) => char.charCodeAt(0));
  return JSON.parse(new TextDecoder().decode(bytes));
}
