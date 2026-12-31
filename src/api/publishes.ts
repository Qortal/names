/**
 * The transaction behind something published on QDN. A search row names it
 * (`latestSignature`, in Core since 6.1), and its publisher can't make up
 * what it says: the account that published it, and the block that has it.
 */
import { within } from '../utils/within';
import { limiter } from './names';

export interface PublishTx {
  creatorAddress: string;
  /** Missing while no block has it. */
  blockHeight?: number;
  /** Missing when it was published without a title, description and tags. */
  metadataHash?: string;
}

/** Core's error for a transaction it doesn't have. */
const TRANSACTION_UNKNOWN = 311;

const known = new Map<string, Promise<PublishTx | null>>();
const queue = limiter(6);

/**
 * The transaction with that signature, asked for once when a block has it.
 * Null when the node doesn't have it; throws when it can't say.
 */
export function findTx(signature: string): Promise<PublishTx | null> {
  let hit = known.get(signature);
  if (!hit) {
    hit = queue(async () => {
      const res = await fetch(
        `/transactions/signature/${encodeURIComponent(signature)}`
      );
      const tx = (await res.json()) as (PublishTx & { error?: number }) | null;
      if (tx?.error === TRANSACTION_UNKNOWN) return null;
      if (!res.ok || typeof tx?.creatorAddress !== 'string')
        throw new Error(`transactions/signature failed: ${res.status}`);
      return tx;
    });
    known.set(signature, hit);
    hit.then(
      (tx) => tx?.blockHeight === undefined && known.delete(signature),
      () => known.delete(signature)
    );
  }
  return hit;
}

/** The same, for one the node named itself: throws when it doesn't have it. */
export async function fetchPublishTx(signature: string): Promise<PublishTx> {
  const tx = await findTx(signature);
  if (!tx) throw new Error('transactions/signature: unknown');
  return tx;
}

/** A search row's metadata: what its publisher wrote about it. */
export interface PublishMetadata {
  title?: string;
  description?: string;
  tags?: string[];
}

type MetadataAnswer = Promise<PublishMetadata | null | undefined>;

/** The node may ask others for metadata for twelve seconds; a read waits this long. */
const METADATA_WAIT_MS = 5_000;
/** The node looks for it again after a minute. */
const METADATA_AGAIN_MS = 60_000;
/**
 * So few at a time, as what else the app asks for has to wait behind them; of
 * one auction's bids fewer still, so the other auctions' have a turn.
 */
const metadataQueue = limiter(3);
const lanes = new Map<string, ReturnType<typeof limiter>>();

/** The turn of what is published beside it: the same identifier up to its last part. */
function laneOf(identifier: string): ReturnType<typeof limiter> {
  const key = identifier.replace(/-[^-]*$/, '');
  const lane = lanes.get(key) ?? limiter(2);
  lanes.set(key, lane);
  return lane;
}

const asked = new Map<string, { answer: MetadataAnswer; answered: number }>();

/**
 * The metadata of a search row that came without it: null when it was
 * published with none, undefined while the node doesn't have it.
 */
export function fetchMetadata(row: {
  service: string;
  name: string;
  identifier: string;
  signature: string;
}): MetadataAnswer {
  const { service, name, identifier, signature } = row;
  let hit = asked.get(signature);
  if (!hit || Date.now() > hit.answered + METADATA_AGAIN_MS) {
    const ask = async () => {
      const tx = await fetchPublishTx(signature);
      if (!tx.metadataHash) return null;
      const path = [service, name, identifier].map(encodeURIComponent);
      const res = await fetch(`/arbitrary/metadata/${path.join('/')}`);
      return res.ok ? ((await res.json()) as PublishMetadata) : undefined;
    };
    const answer = laneOf(identifier)(() => metadataQueue(ask)).catch(
      () => undefined
    );
    // Not again while it is still being asked for.
    const entry = { answer, answered: Infinity };
    void answer.then(() => (entry.answered = Date.now()));
    asked.set(signature, (hit = entry));
  }
  return within(hit.answer, METADATA_WAIT_MS, undefined);
}

export function resetPublishCaches(): void {
  known.clear();
  asked.clear();
  lanes.clear();
}
