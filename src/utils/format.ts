/** QORT amounts: up to 8 decimals, no trailing zeros, locale separators. */
export function formatQort(value: number | string | null | undefined): string {
  const n = typeof value === 'string' ? Number(value) : value;
  if (n === null || n === undefined || !Number.isFinite(n)) return '–';
  return n.toLocaleString(undefined, { maximumFractionDigits: 8 });
}

/** A QORT amount as it can be typed into a field: no signs between thousands. */
export function formatQortPlain(value: number): string {
  return value.toLocaleString(undefined, {
    maximumFractionDigits: 8,
    useGrouping: false,
  });
}

export function shortAddress(address: string): string {
  if (!address) return '';
  if (address.length <= 14) return address;
  return `${address.slice(0, 7)}…${address.slice(-6)}`;
}

export function formatDate(timestamp: number | undefined): string {
  if (!timestamp) return '';
  try {
    return new Date(timestamp).toLocaleDateString(undefined, {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
    });
  } catch {
    return '';
  }
}

export function formatDateTime(timestamp: number | undefined): string {
  if (!timestamp) return '';
  try {
    return new Date(timestamp).toLocaleString(undefined, {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return '';
  }
}

/**
 * How far off a moment is, in the largest whole unit, in the app's language:
 * "in 2 days", "in 3 hours", "in 45 minutes".
 */
export function formatTimeLeft(ms: number, language: string): string {
  let rtf: Intl.RelativeTimeFormat;
  try {
    rtf = new Intl.RelativeTimeFormat(language, { numeric: 'always' });
  } catch {
    rtf = new Intl.RelativeTimeFormat('en', { numeric: 'always' });
  }
  const left = Math.max(0, ms);
  if (left >= 86_400_000)
    return rtf.format(Math.floor(left / 86_400_000), 'day');
  if (left >= 3_600_000)
    return rtf.format(Math.floor(left / 3_600_000), 'hour');
  if (left >= 60_000) return rtf.format(Math.floor(left / 60_000), 'minute');
  return rtf.format(Math.floor(left / 1000), 'second');
}
