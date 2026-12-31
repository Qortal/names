/**
 * What `qortalRequest` rejects with depends on who answered: Core errors are
 * `{ error: number, message }`, Hub's own `{ error: string, message }` or a
 * string, and Hub's Cancel on a publish `{ error: { cancelled: true } }`.
 */

/** A readable message from any of those shapes, or `fallback`. */
export function hubMessage(error: unknown, fallback = ''): string {
  if (typeof error === 'string') return error || fallback;
  if (error instanceof Error) return error.message || fallback;
  const e = error as { error?: unknown; message?: unknown } | null;
  if (typeof e?.error === 'string') return e.error || fallback;
  if (typeof e?.message === 'string') return e.message || fallback;
  return fallback;
}

// Hub's user_declined_* strings in its languages share these roots, plus
// English "cancel" (as Q-Shop checks them).
const DECLINE =
  /declin|cancel|rechaz|refus|ablehn|abgelehnt|отклон|拒否|拒绝|kieltäyt|keeldus|rifiut|recus|رفض/i;

/** The user said no (or cancelled) in a Hub dialog: nothing to report. */
export function isHubDecline(error: unknown): boolean {
  const e = error as { error?: { cancelled?: unknown } } | null;
  if (
    e &&
    typeof e === 'object' &&
    e.error &&
    typeof e.error === 'object' &&
    e.error.cancelled
  )
    return true;
  return DECLINE.test(hubMessage(error));
}

/** The node's q-apps.js stopped waiting for an answer: what became of the request is open. */
export function isHubTimeout(error: unknown): boolean {
  return /timed out/i.test(hubMessage(error));
}
