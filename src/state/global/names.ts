import { atom } from 'jotai';
import type { MarketKind, MarketSort } from '../../utils/market';
import type { MyNamesSort } from '../../utils/myNamesSort';

export const isNamePendingTx = (
  name: string,
  pendingTxs: PendingTxsState
): boolean => {
  for (const category of Object.keys(pendingTxs) as TransactionCategory[]) {
    const txMap = pendingTxs[category];
    if (!txMap) continue;

    for (const tx of Object.values(txMap)) {
      if (tx.name === name) {
        return true;
      }
    }
  }

  return false;
};

interface AdditionalFields {
  callback: () => void;
  status: 'PENDING';
}
interface RegisterNameTransaction {
  type: 'REGISTER_NAME';
  timestamp: number;
  reference: string;
  fee: string;
  signature: string;
  txGroupId: number;
  blockHeight: number;
  approvalStatus: 'NOT_REQUIRED';
  creatorAddress: string;
  registrantPublicKey: string;
  name: string;
  data: string;
}

interface UpdateNameTransaction {
  type: 'UPDATE_NAME';
  timestamp: number;
  reference: string;
  fee: string;
  signature: string;
  txGroupId: number;
  blockHeight: number;
  approvalStatus: 'NOT_REQUIRED';
  creatorAddress: string;
  ownerPublicKey: string;
  name: string;
  newName: string;
  newData: string;
}

export interface SellNameTransaction {
  type: 'SELL_NAME';
  timestamp: number;
  reference: string;
  fee: string;
  signature: string;
  txGroupId: number;
  blockHeight: number;
  approvalStatus: 'NOT_REQUIRED';
  creatorAddress: string;
  ownerPublicKey: string;
  name: string;
  amount: string;
}

interface CancelSellNameTransaction {
  type: 'CANCEL_SELL_NAME';
  timestamp: number;
  reference: string;
  fee: string;
  signature: string;
  txGroupId: number;
  blockHeight: number;
  approvalStatus: 'NOT_REQUIRED';
  creatorAddress: string;
  ownerPublicKey: string;
  name: string;
}

interface BuyNameTransaction {
  type: 'BUY_NAME';
  timestamp: number;
  reference: string;
  fee: string;
  signature: string;
  txGroupId: number;
  blockHeight: number;
  approvalStatus: 'NOT_REQUIRED';
  creatorAddress: string;
  buyerPublicKey: string;
  name: string;
  amount: string;
  seller: string;
}

export type NameTransactions =
  | (RegisterNameTransaction & AdditionalFields)
  | (UpdateNameTransaction & AdditionalFields)
  | (SellNameTransaction & AdditionalFields)
  | (CancelSellNameTransaction & AdditionalFields)
  | (BuyNameTransaction & AdditionalFields);

type TransactionMap = {
  [signature: string]: NameTransactions;
};

export type TransactionCategory = NameTransactions['type'];

export type PendingTxsState = {
  [key in TransactionCategory]?: TransactionMap;
};

export interface Names {
  name: string;
  owner: string;
}
export interface NamesForSale {
  name: string;
  /** Core sends it as a string such as "12.50000000". */
  salePrice: number;
  /** The rest of Core's answer, when the row came from /names/forsale. */
  owner?: string;
  registered?: number;
}
export const namesAtom = atom<Names[]>([]);
export const primaryNameAtom = atom('');
/** How My names orders the names, kept while the app is open. */
export const myNamesSortAtom = atom<MyNamesSort>('oldest');
/** Names for sale's filter and order, kept while the app is open. */
export const marketKindAtom = atom<MarketKind>('all');
export const marketSortAtom = atom<MarketSort>('newest');
export const forSaleAtom = atom<NamesForSale[]>([]);
/** Where each list's first load stands; a failed refresh keeps 'ready'. */
export type ListStatus = 'idle' | 'loading' | 'ready' | 'error';
export const forSaleStatusAtom = atom<ListStatus>('idle');
export const namesStatusAtom = atom<ListStatus>('idle');
export const pendingTxsAtom = atom<PendingTxsState>({});

export const sortedPendingTxsByCategoryAtom = (category: string) =>
  atom((get) => {
    const txsByCategory = get(pendingTxsAtom)[category as TransactionCategory];
    if (!txsByCategory) return [];

    return Object.values(txsByCategory).sort(
      (a, b) => b.timestamp - a.timestamp
    ); // Newest to oldest
  });

export const allSortedPendingTxsAtom = atom((get) => {
  const allTxsByCategory = get(pendingTxsAtom);

  const allTxs = Object.values(allTxsByCategory)
    .flatMap((categoryMap) => Object.values(categoryMap))
    .filter((tx) => typeof tx.timestamp === 'number');

  return allTxs.sort((a, b) => b.timestamp - a.timestamp);
});

export const refreshAtom = atom(0);

/**
 * Bumped after this session starts or ends an auction, bids, or hands a name
 * over, so the lists and an open auction read it again.
 */
export const auctionsVersionAtom = atom(0);

/**
 * Bumped per name after this session publishes its avatar, so every image of
 * that avatar loads again instead of showing the cached one.
 */
export const avatarVersionsAtom = atom<Record<string, number>>({});
export const forceRefreshAtom = atom(null, (get, set) => {
  set(refreshAtom, get(refreshAtom) + 1);
});
