import { mockFetchRoute } from './setup';

export interface ChainTx {
  creatorAddress: string;
  /** Missing while no block has it. */
  blockHeight?: number;
  metadataHash?: string;
}

/**
 * What the node says of the transactions behind QDN rows (their
 * `latestSignature`), and of its blocks. A block's height is its time here.
 */
export function mockChain(last: number) {
  const chain = {
    /** When the node's last block was made. */
    last,
    txs: new Map<string, ChainTx>(),
    /** It doesn't answer for these. */
    away: new Set<string>(),
  };
  mockFetchRoute('/transactions/signature/', ({ pathname }) => {
    const signature = decodeURIComponent(pathname.split('/').pop() ?? '');
    if (chain.away.has(signature)) return new Response('', { status: 503 });
    return (
      chain.txs.get(signature) ??
      new Response('{"error":311,"message":"transaction unknown"}', {
        status: 404,
      })
    );
  });
  mockFetchRoute('/blocks/byheight/', ({ pathname }) => ({
    timestamp: Number(pathname.split('/').pop()),
  }));
  mockFetchRoute('/blocks/last', () => ({ timestamp: chain.last }));
  return chain;
}
