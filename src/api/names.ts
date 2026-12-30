/**
 * Reads against the node that load whole lists or rarely change: lists come
 * in pages (never `limit=0`), fees are fetched once per session, and avatar
 * checks go out in batches and are kept for a few minutes. The five actions
 * on a name are in api/nameActions.ts.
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

/**
 * GET_ACCOUNT_NAMES in pages of 100. The node's q-apps.js leaves the limit and
 * the offset out, so an answer can also have all of them, whatever the page.
 */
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
    const known = byName.size;
    for (const row of batch as Names[]) byName.set(row.name, row);
    if (batch.length !== ACCOUNT_NAMES_PAGE || byName.size === known)
      return [...byName.values()];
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

/** Names asked for within this window go out together, even from separate callers. */
export const AVATAR_GATHER_MS = 25;

type Waiter = {
  resolve: (has: boolean) => void;
  reject: (error: unknown) => void;
};
let gathering: Map<string, Waiter> | null = null;

function sendGathered(queue: Map<string, Waiter>): void {
  const names = [...queue.keys()];
  for (let i = 0; i < names.length; i += AVATAR_BATCH) {
    const batch = names.slice(i, i + AVATAR_BATCH);
    fetchAvatarBatch(batch).then(
      (found) => {
        for (const name of batch) {
          const has = found.has(name);
          rememberAvatar(name, has);
          queue.get(name)?.resolve(has);
        }
      },
      (error) => {
        for (const name of batch) queue.get(name)?.reject(error);
      }
    );
  }
}

/** One name's answer, from a search shared with every name asked for meanwhile. */
function requestAvatar(name: string): Promise<boolean> {
  const inflight = avatarInflight.get(name);
  if (inflight) return inflight;
  if (!gathering) {
    const queue = new Map<string, Waiter>();
    gathering = queue;
    setTimeout(() => {
      if (gathering === queue) gathering = null;
      sendGathered(queue);
    }, AVATAR_GATHER_MS);
  }
  const queue = gathering;
  const answer = new Promise<boolean>((resolve, reject) => {
    queue.set(name, { resolve, reject });
  }).finally(() => avatarInflight.delete(name));
  avatarInflight.set(name, answer);
  return answer;
}

/**
 * Which of these names have an avatar published (THUMBNAIL `qortal_avatar`),
 * with one search per 50 names instead of one per name. Both answers are kept
 * for 5 minutes. Names asked for at about the same time, by any caller, share
 * one search, so each avatar on screen can ask for itself. When a search fails
 * this does too, once `knownAvatar` has what the others found.
 */
export async function checkAvatars(
  names: string[]
): Promise<Map<string, boolean>> {
  const result = new Map<string, boolean>();
  const waits: Promise<unknown>[] = [];
  for (const name of new Set(names)) {
    const known = knownAvatar(name);
    if (known !== null) {
      result.set(name, known);
      continue;
    }
    waits.push(requestAvatar(name).then((has) => result.set(name, has)));
  }
  const failed = (await Promise.allSettled(waits)).find(
    (answer) => answer.status === 'rejected'
  );
  if (failed?.status === 'rejected') throw failed.reason;
  return result;
}

/** One registered name, as Core's /names endpoints return it. */
export interface NameInfo {
  name: string;
  owner: string;
  registered?: number;
  updated?: number;
  isForSale?: boolean;
  salePrice?: number;
}

function isNameInfo(row: unknown): row is NameInfo {
  const r = row as Partial<NameInfo> | null;
  return typeof r?.name === 'string' && typeof r?.owner === 'string';
}

export const NAMES_PAGE = 50;
/** Rows a search reads at once when few of them may be what was typed. */
const NAMES_SCAN_PAGE = 1_000;

export interface NamesPage {
  names: NameInfo[];
  /** Where the next page starts, or null when there are no more names. */
  next: number | null;
}

async function fetchNameRows(
  query: string,
  offset: number,
  limit: number,
  signal?: AbortSignal
): Promise<unknown[]> {
  const path = query
    ? `/names/search?query=${encodeURIComponent(query)}&prefix=false&limit=${limit}&offset=${offset}`
    : `/names?limit=${limit}&offset=${offset}&reverse=false`;
  const res = await fetch(path, { signal });
  if (!res.ok) throw new Error(`names failed: ${res.status}`);
  const rows: unknown = await res.json();
  if (!Array.isArray(rows)) throw new Error('names: unexpected response');
  return rows;
}

/**
 * A page of every registered name, or of the names containing `query`.
 * Core sorts both by name and matches the query without regard to case. It
 * reads `_` and `%` as "any character" and "anything", so with one of them
 * its rows are read on until a page of them has what was typed, or `signal`
 * ends it.
 */
export async function fetchNamesPage(
  query: string,
  offset: number,
  signal?: AbortSignal
): Promise<NamesPage> {
  const typed = query.trim();
  const loose = /[_%]/.test(typed);
  const limit = loose ? NAMES_SCAN_PAGE : NAMES_PAGE;
  const names: NameInfo[] = [];
  for (let from = offset; ; from += limit) {
    const rows = await fetchNameRows(typed, from, limit, signal);
    signal?.throwIfAborted();
    names.push(
      ...rows
        .filter(isNameInfo)
        .filter(
          (row) =>
            !loose || row.name.toLowerCase().includes(typed.toLowerCase())
        )
    );
    if (rows.length < limit) return { names, next: null };
    if (!loose || names.length >= NAMES_PAGE)
      return { names, next: from + limit };
  }
}

/** A QDN resource published under a name. */
export interface PublishedResource {
  service: string;
  identifier?: string;
  size?: number;
  created?: number;
  updated?: number;
}

export const PUBLISHED_LIMIT = 100;

/** The newest resources published under exactly this name, newest first. */
export async function fetchPublished(
  name: string,
  limit = PUBLISHED_LIMIT
): Promise<PublishedResource[]> {
  // Without `prefix`, Core matches the name exactly, case included.
  const res = await fetch(
    `/arbitrary/resources/searchsimple?name=${encodeURIComponent(name)}&limit=${limit}&reverse=true`
  );
  if (!res.ok) throw new Error(`published search failed: ${res.status}`);
  const rows: unknown = await res.json();
  if (!Array.isArray(rows))
    throw new Error('published search: unexpected response');
  return (rows as PublishedResource[]).filter(
    (row) => typeof row?.service === 'string'
  );
}

/** A name as Core holds it now: its owner, and its price when for sale. */
export interface NameState {
  name: string;
  /** '' when nobody has the name, such as one renamed since. */
  owner: string;
  forSale: boolean;
  price: number | null;
}

/** Core's error code for a name nobody has. */
const NAME_UNKNOWN = 401;

/** The name as Core has it now; null when the node can't say. */
export async function fetchNameState(name: string): Promise<NameState | null> {
  try {
    const res = await fetch(`/names/${encodeURIComponent(name)}`);
    const data = (await res.json()) as Partial<NameInfo> & {
      salePrice?: unknown;
      error?: unknown;
    };
    if (data?.error === NAME_UNKNOWN)
      return { name, owner: '', forSale: false, price: null };
    if (!res.ok || data?.error !== undefined || typeof data?.owner !== 'string')
      return null;
    const price = Number(data.salePrice);
    return {
      name: typeof data.name === 'string' ? data.name : name,
      owner: data.owner,
      forSale: data.isForSale === true,
      price: Number.isFinite(price) && price > 0 ? price : null,
    };
  } catch {
    return null;
  }
}

/** When each name was last listed, from the latest 100 SELL_NAME transactions. */
export async function fetchListingTimes(): Promise<Map<string, number>> {
  const res = await fetch(
    '/transactions/search?txType=SELL_NAME&confirmationStatus=CONFIRMED&limit=100&reverse=true'
  );
  if (!res.ok) throw new Error(`transactions/search failed: ${res.status}`);
  const rows: unknown = await res.json();
  const times = new Map<string, number>();
  if (!Array.isArray(rows)) return times;
  for (const tx of rows) {
    const name = (tx as { name?: unknown })?.name;
    const at = Number((tx as { timestamp?: unknown })?.timestamp);
    if (typeof name === 'string' && Number.isFinite(at) && !times.has(name))
      times.set(name, at);
  }
  return times;
}

/**
 * An address's primary name as Core has it now, or '' when it has none.
 * Hub's GET_PRIMARY_NAME gives the account's chosen name instead. Throws when
 * the node can't say.
 */
export async function fetchPrimaryName(address: string): Promise<string> {
  const res = await fetch(`/names/primary/${encodeURIComponent(address)}`);
  const data = (await res.json()) as { name?: unknown; error?: unknown } | null;
  if (!res.ok || data?.error !== undefined)
    throw new Error(`names/primary failed: ${res.status}`);
  return typeof data?.name === 'string' ? data.name : '';
}

/**
 * Whether Core refuses to sell the name for now: it is its owner's primary
 * name, and they own others too. Throws when the node can't say.
 */
export async function isPrimaryLocked(
  name: string,
  owner: string
): Promise<boolean> {
  if ((await fetchPrimaryName(owner)) !== name) return false;
  const res = await fetch(
    `/names/address/${encodeURIComponent(owner)}?limit=2`
  );
  const names: unknown = await res.json();
  if (!res.ok || !Array.isArray(names))
    throw new Error(`names/address failed: ${res.status}`);
  return names.length > 1;
}

const primaryNames = new Map<string, Promise<string | null>>();
/** Runs at most `max` tasks at once, the rest in turn. */
export function limiter(max: number) {
  let active = 0;
  const waiting: Array<() => void> = [];
  return async function run<T>(task: () => Promise<T>): Promise<T> {
    if (active >= max)
      await new Promise<void>((resolve) => waiting.push(resolve));
    active++;
    try {
      return await task();
    } finally {
      active--;
      waiting.shift()?.();
    }
  };
}

const primaryQueue = limiter(4);

/**
 * An address's primary name, read once a session; null when it has none, or
 * when the node couldn't say (it is asked again next time then).
 */
export function primaryNameOf(address: string): Promise<string | null> {
  let hit = primaryNames.get(address);
  if (!hit) {
    hit = primaryQueue(() => fetchPrimaryName(address)).then(
      (name) => name || null,
      () => {
        primaryNames.delete(address);
        return null;
      }
    );
    primaryNames.set(address, hit);
  }
  return hit;
}

/** For tests: forget everything cached this session. */
export function resetNamesApiCaches(): void {
  primaryNames.clear();
  feeCache.clear();
  avatarCache.clear();
  avatarInflight.clear();
  gathering = null;
}
