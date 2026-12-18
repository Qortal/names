/**
 * Reads against the node that load whole lists or rarely change: lists come
 * in pages (never `limit=0`), fees are fetched once per session, and avatar
 * checks go out in batches and are kept for a few minutes. The write actions
 * (register, update, sell, cancel, buy, publish an avatar) stay in the
 * components that start them.
 */
import type { Names, NamesForSale } from '../state/global/names';

export const FOR_SALE_PAGE = 100;
/** Hard ceiling: 50 pages of 100 = 5,000 names for sale. Logged when hit. */
export const FOR_SALE_MAX_PAGES = 50;
export const ACCOUNT_NAMES_PAGE = 100;
/** Hard ceiling: 10 pages of 100 = 1,000 names on one account. Logged when hit. */
export const ACCOUNT_NAMES_MAX_PAGES = 10;

export interface PagedLoad<T> {
  /** Called after each page with everything loaded so far, so the UI can paint early. */
  onPage?: (rows: T[], done: boolean) => void;
}

/**
 * GET /names/forsale, a page at a time. Core orders the list by name, so the
 * pages line up; a sale that ends while the pages load can move one name
 * across a page boundary, which the next refresh puts right. A name seen
 * twice is kept once.
 */
export async function fetchNamesForSale(
  options: PagedLoad<NamesForSale> = {}
): Promise<NamesForSale[]> {
  const byName = new Map<string, NamesForSale>();
  for (let page = 0; page < FOR_SALE_MAX_PAGES; page++) {
    const res = await fetch(
      `/names/forsale?limit=${FOR_SALE_PAGE}&offset=${page * FOR_SALE_PAGE}&reverse=false`
    );
    if (!res.ok) throw new Error(`names/forsale failed: ${res.status}`);
    const batch: unknown = await res.json();
    if (!Array.isArray(batch)) {
      throw new Error('names/forsale: unexpected response');
    }
    for (const row of batch as NamesForSale[]) byName.set(row.name, row);
    const done = batch.length < FOR_SALE_PAGE;
    options.onPage?.([...byName.values()], done);
    if (done) return [...byName.values()];
  }
  console.warn(`names/forsale: stopped after ${FOR_SALE_MAX_PAGES} pages`);
  return [...byName.values()];
}

/** GET_ACCOUNT_NAMES in pages of 100, instead of one request with `limit: 0`. */
export async function fetchAccountNames(address: string): Promise<Names[]> {
  const byName = new Map<string, Names>();
  for (let page = 0; page < ACCOUNT_NAMES_MAX_PAGES; page++) {
    const batch: unknown = await qortalRequest({
      action: 'GET_ACCOUNT_NAMES',
      address,
      limit: ACCOUNT_NAMES_PAGE,
      offset: page * ACCOUNT_NAMES_PAGE,
      reverse: false,
    });
    if (!Array.isArray(batch)) {
      throw new Error('GET_ACCOUNT_NAMES: unexpected response');
    }
    for (const row of batch as Names[]) byName.set(row.name, row);
    if (batch.length < ACCOUNT_NAMES_PAGE) return [...byName.values()];
  }
  console.warn(
    `GET_ACCOUNT_NAMES: stopped after ${ACCOUNT_NAMES_MAX_PAGES} pages`
  );
  return [...byName.values()];
}

const feeCache = new Map<string, Promise<number>>();

/** A transaction type's unit fee in QORT, fetched once per type per session. */
export function getUnitFee(txType: string): Promise<number> {
  let pending = feeCache.get(txType);
  if (!pending) {
    pending = fetch(
      `/transactions/unitfee?txType=${encodeURIComponent(txType)}`
    ).then(async (res) => {
      if (!res.ok) throw new Error(`unitfee ${txType} failed: ${res.status}`);
      const fee = Number(await res.text());
      if (!Number.isFinite(fee)) {
        throw new Error(`unitfee ${txType}: not a number`);
      }
      return Number((fee / 1e8).toFixed(8));
    });
    // A failed lookup is forgotten, so the next caller asks again.
    pending.catch(() => feeCache.delete(txType));
    feeCache.set(txType, pending);
  }
  return pending;
}

/** Core's searchsimple takes several `name=` params; keep each request modest. */
export const AVATAR_BATCH = 50;
export const AVATAR_IDENTIFIER = 'qortal_avatar';
const AVATAR_TTL_MS = 5 * 60_000;

const avatarCache = new Map<string, { has: boolean; expires: number }>();
const avatarInflight = new Map<string, Promise<boolean>>();

/** What the session already knows about a name's avatar, or null. */
export function knownAvatar(name: string): boolean | null {
  const hit = avatarCache.get(name);
  return hit && hit.expires > Date.now() ? hit.has : null;
}

export function rememberAvatar(name: string, has: boolean): void {
  avatarCache.set(name, { has, expires: Date.now() + AVATAR_TTL_MS });
}

export function forgetAvatar(name: string): void {
  avatarCache.delete(name);
}

async function fetchAvatarBatch(names: string[]): Promise<Set<string>> {
  // Exact matches: without `prefix` or `caseInsensitive`, Core compares the
  // identifier and each name with `=`, so "Endo" never matches Endor's avatar.
  const query =
    `service=THUMBNAIL&identifier=${AVATAR_IDENTIFIER}&limit=${names.length}` +
    names.map((name) => `&name=${encodeURIComponent(name)}`).join('');
  const res = await fetch(`/arbitrary/resources/searchsimple?${query}`);
  if (!res.ok) throw new Error(`avatar search failed: ${res.status}`);
  const rows: unknown = await res.json();
  if (!Array.isArray(rows))
    throw new Error('avatar search: unexpected response');
  return new Set(
    (rows as Array<{ name?: unknown }>)
      .map((row) => row.name)
      .filter((name): name is string => typeof name === 'string')
  );
}

/**
 * Which of these names have an avatar published (THUMBNAIL `qortal_avatar`),
 * with one search per 50 names instead of one per name. Both answers are kept
 * for 5 minutes, and callers asking at the same time share one request.
 */
export async function checkAvatars(
  names: string[]
): Promise<Map<string, boolean>> {
  const result = new Map<string, boolean>();
  const waits: Promise<unknown>[] = [];
  const missing: string[] = [];
  for (const name of new Set(names)) {
    const known = knownAvatar(name);
    if (known !== null) {
      result.set(name, known);
      continue;
    }
    const inflight = avatarInflight.get(name);
    if (inflight) {
      waits.push(inflight.then((has) => result.set(name, has)));
      continue;
    }
    missing.push(name);
  }
  for (let i = 0; i < missing.length; i += AVATAR_BATCH) {
    const batch = missing.slice(i, i + AVATAR_BATCH);
    const request = fetchAvatarBatch(batch);
    for (const name of batch) {
      const one = request
        .then((found) => {
          const has = found.has(name);
          rememberAvatar(name, has);
          return has;
        })
        .finally(() => avatarInflight.delete(name));
      avatarInflight.set(name, one);
      waits.push(one.then((has) => result.set(name, has)));
    }
  }
  await Promise.all(waits);
  return result;
}

/** For tests: forget everything cached this session. */
export function resetNamesApiCaches(): void {
  feeCache.clear();
  avatarCache.clear();
  avatarInflight.clear();
}
