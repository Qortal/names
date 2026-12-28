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

const known = new Map<string, Promise<PublishTx>>();
const queue = limiter(6);

/** Asked for once when a block has it. Throws when the node can't say. */
export function fetchPublishTx(signature: string): Promise<PublishTx> {
  let hit = known.get(signature);
  if (!hit) {
    hit = queue(async () => {
      const res = await fetch(
        `/transactions/signature/${encodeURIComponent(signature)}`
      );
      const tx = (await res.json()) as PublishTx | null;
      if (!res.ok || typeof tx?.creatorAddress !== 'string')
        throw new Error(`transactions/signature failed: ${res.status}`);
      return tx;
    });
    known.set(signature, hit);
    hit.then(
      (tx) => tx.blockHeight === undefined && known.delete(signature),
      () => known.delete(signature)
    );
  }
  return hit;
}

/** A search row's metadata: what its publisher wrote about it. */
export interface PublishMetadata {
  title?: string;
  description?: string;
  tags?: string[];
}

/** The node may ask others for metadata for twelve seconds; a read waits this long. */
const METADATA_WAIT_MS = 5_000;
/** The node looks for it again after a minute. */
const METADATA_AGAIN_MS = 60_000;

const asked = new Map<
  string,
  { at: number; answer: Promise<PublishMetadata | null | undefined> }
>();

/**
 * The metadata of a search row that came without it: null when it was
 * published with none, undefined while the node doesn't have it.
 */
export function fetchMetadata(row: {
  service: string;
  name: string;
  identifier: string;
  signature: string;
}): Promise<PublishMetadata | null | undefined> {
  const { service, name, identifier, signature } = row;
  let hit = asked.get(signature);
  if (!hit || Date.now() - hit.at > METADATA_AGAIN_MS) {
    const ask = async () => {
      const tx = await fetchPublishTx(signature);
      if (!tx.metadataHash) return null;
      const path = [service, name, identifier].map(encodeURIComponent);
      const res = await fetch(`/arbitrary/metadata/${path.join('/')}`);
      return res.ok ? ((await res.json()) as PublishMetadata) : undefined;
    };
    hit = { at: Date.now(), answer: ask().catch(() => undefined) };
    asked.set(signature, hit);
  }
  return within(hit.answer, METADATA_WAIT_MS, undefined);
}

export function resetPublishCaches(): void {
  known.clear();
  asked.clear();
}
