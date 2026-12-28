/**
 * The five actions on a name. Hub shows each one to the person, signs it and
 * sends it to the node.
 */
import { unansweredSignature, type NameTx } from '../state/global/names';
import { hubMessage, isHubDecline } from '../utils/hubErrors';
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

/** The node's q-apps.js rejects with this string once the time is up. */
const isTimeout = (error: unknown) => /timed out/i.test(hubMessage(error));

/** What an action's transaction will carry, for looking it up. */
function expectedTx(action: NameAction, creatorAddress: string): NameTx {
  const name =
    action.action === 'REGISTER_NAME'
      ? action.name
      : action.action === 'UPDATE_NAME'
        ? action.oldName
        : action.nameForSale;
  return {
    type: action.action,
    signature: unansweredSignature(action.action, name),
    timestamp: Date.now(),
    creatorAddress,
    name,
    ...(action.action === 'UPDATE_NAME' && { newName: action.newName }),
  } as NameTx;
}

/**
 * The transaction that was sent for `wanted`, or null when the node has none.
 * Its search by address leaves out what no block has yet, so this reads the
 * newest of the kind: 20 of them go back days. Throws when the node can't say.
 */
export async function findSentTx(wanted: NameTx): Promise<NameTx | null> {
  const res = await fetch(
    `/transactions/search?txType=${wanted.type}&confirmationStatus=BOTH&limit=20&reverse=true`
  );
  if (!res.ok) throw new Error(`transactions/search failed: ${res.status}`);
  const rows = (await res.json()) as NameTx[];
  if (!Array.isArray(rows))
    throw new Error('transactions/search: unexpected response');
  const newName = (tx: NameTx) =>
    tx.type === 'UPDATE_NAME' ? tx.newName : undefined;
  return (
    rows.find(
      (tx) =>
        tx.type === wanted.type &&
        tx.creatorAddress === wanted.creatorAddress &&
        tx.name === wanted.name &&
        newName(tx) === newName(wanted) &&
        tx.timestamp >= wanted.timestamp - CLOCK_MARGIN_MS
    ) ?? null
  );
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
 * The name somebody else has now that a waiting transaction needed: Core
 * takes it into no block any more. Null when there is none, or Core can't say.
 */
export async function nameLostBy(tx: NameTx): Promise<string | null> {
  const holder = tx.type === 'BUY_NAME' ? tx.seller : tx.creatorAddress;
  if (!holder) return null;
  const state = await fetchNameState(tx.name);
  if (state?.owner && ![holder, tx.creatorAddress].includes(state.owner))
    return tx.name;
  if (tx.type !== 'UPDATE_NAME') return null;
  const wanted = await fetchNameState(tx.newName);
  return wanted?.owner && wanted.owner !== tx.creatorAddress
    ? tx.newName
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
    if (!isTimeout(error))
      return { kind: 'failed', message: hubMessage(error) };
  }
  const found = await findSentTx(wanted).catch(() => null);
  return found ? { kind: 'sent', tx: found } : { kind: 'unknown', tx: wanted };
}
