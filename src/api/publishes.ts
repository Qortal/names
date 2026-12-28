/**
 * The transaction behind something published on QDN. A search row names it
 * (`latestSignature`, in Core since 6.1), and its publisher can't make up
 * what it says: the account that published it, and the block that has it.
 */
import { limiter } from './names';

export interface PublishTx {
  creatorAddress: string;
  /** Missing while no block has it. */
  blockHeight?: number;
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

export function resetPublishCaches(): void {
  known.clear();
}
