/**
 * The five actions on a name. Hub shows each one to the person, signs it and
 * sends it to the node.
 */
import { unansweredSignature, type NameTx } from '../state/global/names';
import { hubMessage, isHubDecline, isHubTimeout } from '../utils/hubErrors';
import { toAtomic } from '../utils/sellNameTx';
import { fetchNameState } from './names';

export type NameAction =
  | { action: 'REGISTER_NAME'; name: string }
  | { action: 'UPDATE_NAME'; oldName: string; newName: string }
  | { action: 'SELL_NAME'; nameForSale: string; salePrice: number }
  | { action: 'CANCEL_SELL_NAME'; nameForSale: string }
  | { action: 'BUY_NAME'; nameForSale: string };

export type NameActionOutcome =
  | { kind: 'sent'; tx: NameTx }
  /** The person said no in Hub. */
  | { kind: 'declined' }
  /** Hub or the node refused it; `message` is their reason, or empty. */
  | { kind: 'failed'; message: string }
  /** No answer, and the node has nothing of it (yet). */
  | { kind: 'unknown'; tx: NameTx };

/**
 * How long an action waits for its answer. On its own `qortalRequest` gives
 * these 30 seconds, while Hub's approval stays open for a minute: a slower
 * yes looked like an error although the transaction was sent.
 */
const ANSWER_MS = 5 * 60_000;

/** The node's clock may run behind this device's. */
const CLOCK_MARGIN_MS = 60_000;

/** The name an action is about: for a rename, the one it has now. */
export const nameIn = (action: NameAction): string =>
  action.action === 'REGISTER_NAME'
    ? action.name
    : action.action === 'UPDATE_NAME'
      ? action.oldName
      : action.nameForSale;

/** What an action's transaction will carry, for looking it up. */
function expectedTx(action: NameAction, creatorAddress: string): NameTx {
  const name = nameIn(action);
  return {
    type: action.action,
    signature: unansweredSignature(action.action, name),
    timestamp: Date.now(),
    creatorAddress,
    name,
    ...(action.action === 'UPDATE_NAME' && { newName: action.newName }),
  } as NameTx;
}

/** Twenty of a kind usually go back days. */
const SEARCH_PAGE = 20;
const SEARCH_MAX_PAGES = 50;

/**
 * The transaction that was sent for `wanted`, or null when the node has none.
 * Its search by address leaves out what no block has yet, so this reads
 * everybody's of the kind, newest first, back to when it was asked for.
 * Throws when the node can't say.
 */
export async function findSentTx(wanted: NameTx): Promise<NameTx | null> {
  const since = wanted.timestamp - CLOCK_MARGIN_MS;
  const newName = (tx: NameTx) =>
    tx.type === 'UPDATE_NAME' ? tx.newName : undefined;
  for (let page = 0; page < SEARCH_MAX_PAGES; page++) {
    const offset = page ? `&offset=${page * SEARCH_PAGE}` : '';
    const res = await fetch(
      `/transactions/search?txType=${wanted.type}&confirmationStatus=BOTH&limit=${SEARCH_PAGE}&reverse=true${offset}`
    );
    if (!res.ok) throw new Error(`transactions/search failed: ${res.status}`);
    const rows = (await res.json()) as NameTx[];
    if (!Array.isArray(rows))
      throw new Error('transactions/search: unexpected response');
    const found = rows.find(
      (tx) =>
        tx.type === wanted.type &&
        tx.creatorAddress === wanted.creatorAddress &&
        tx.name === wanted.name &&
        newName(tx) === newName(wanted) &&
        tx.timestamp >= since
    );
    if (found) return found;
    if (rows.length < SEARCH_PAGE || rows[rows.length - 1].timestamp < since)
      return null;
  }
  throw new Error('transactions/search: too many since then');
}

const TX_TYPES: NameTx['type'][] = [
  'REGISTER_NAME',
  'UPDATE_NAME',
  'SELL_NAME',
  'CANCEL_SELL_NAME',
  'BUY_NAME',
];

/** The account's transactions on names that no block has yet. */
export async function fetchWaitingTxs(address: string): Promise<NameTx[]> {
  const types = TX_TYPES.map((type) => `txType=${type}`).join('&');
  const res = await fetch(`/transactions/unconfirmed?${types}`);
  if (!res.ok)
    throw new Error(`transactions/unconfirmed failed: ${res.status}`);
  const rows = (await res.json()) as NameTx[];
  if (!Array.isArray(rows))
    throw new Error('transactions/unconfirmed: unexpected response');
  return rows.filter((tx) => tx.creatorAddress === address);
}

/**
 * When the node's last block was made. One that is behind doesn't have the
 * later ones yet. Throws when it can't say.
 */
export async function lastBlockTime(): Promise<number> {
  const res = await fetch('/blocks/last');
  const block = (await res.json()) as { timestamp?: unknown } | null;
  if (!res.ok || typeof block?.timestamp !== 'number')
    throw new Error(`blocks/last failed: ${res.status}`);
  return block.timestamp;
}

/** Why Core takes a waiting transaction into no block, as things stand. */
export type Obstacle =
  /** Somebody else has this name, which it needed. */
  | { kind: 'lost'; name: string }
  /** The name it buys isn't on sale at its price; it could be again. */
  | { kind: 'price' };

/** What keeps a waiting transaction out; null for nothing, or if Core can't say. */
export async function obstacleTo(tx: NameTx): Promise<Obstacle | null> {
  const holder = tx.type === 'BUY_NAME' ? tx.seller : tx.creatorAddress;
  if (!holder) return null;
  const state = await fetchNameState(tx.name);
  if (state?.owner && ![holder, tx.creatorAddress].includes(state.owner))
    return { kind: 'lost', name: tx.name };
  if (tx.type === 'BUY_NAME') {
    const paid = Number(tx.amount);
    // Theirs already: a block took it a moment ago.
    if (state?.owner !== tx.seller || !(paid > 0)) return null;
    const onSale =
      state.price !== null && toAtomic(state.price) === toAtomic(paid);
    return state.forSale && onSale ? null : { kind: 'price' };
  }
  if (tx.type !== 'UPDATE_NAME') return null;
  const wanted = await fetchNameState(tx.newName);
  return wanted?.owner && wanted.owner !== tx.creatorAddress
    ? { kind: 'lost', name: tx.newName }
    : null;
}

/**
 * Sends the action from the account at `address`. When no answer comes, the
 * node is asked for the transaction: that it failed would be a guess.
 */
export async function sendNameAction(
  action: NameAction,
  address: string
): Promise<NameActionOutcome> {
  const wanted = expectedTx(action, address);
  try {
    const tx = await qortalRequestWithTimeout(action, ANSWER_MS);
    if (tx?.signature)
      return { kind: 'sent', tx: { ...tx, type: action.action } };
  } catch (error) {
    if (isHubDecline(error)) return { kind: 'declined' };
    if (!isHubTimeout(error))
      return { kind: 'failed', message: hubMessage(error) };
  }
  const found = await findSentTx(wanted).catch(() => null);
  return found ? { kind: 'sent', tx: found } : { kind: 'unknown', tx: wanted };
}
