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
      if (tx.name === name && tx.status !== 'STUCK') {
        return true;
      }
    }
  }

  return false;
};

/**
 * The account's transaction of this kind on the name, until a block has it
 * or it got stuck.
 */
export const waitingTx = (
  type: TransactionCategory,
  name: string,
  pendingTxs: PendingTxsState
): NameTransactions | null =>
  Object.values(pendingTxs[type] ?? {}).find(
    (tx) => tx.name === name && tx.status !== 'STUCK'
  ) ?? null;

interface AdditionalFields {
  /**
   * PENDING: sent, and waiting for its block. UNANSWERED: nobody said whether
   * it was sent, so the node is asked for it, and its signature is made up.
   * STUCK: no block took it so far and maybe none will, so it holds nothing
   * back: of two on the same name, Core takes only one.
   */
  status: 'PENDING' | 'UNANSWERED' | 'STUCK';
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

/** A transaction on a name, as Core and Hub give it. */
export type NameTx =
  | RegisterNameTransaction
  | UpdateNameTransaction
  | SellNameTransaction
  | CancelSellNameTransaction
  | BuyNameTransaction;

export type NameTransactions = NameTx & AdditionalFields;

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
/** The account's primary name as Core has it, '' when it has none. */
export const primaryNameAtom = atom('');
/** An address's QORT, as the node last gave it (useBalance). */
export const balanceAtom = atom<{ address: string; value: number } | null>(
  null
);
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

/** Stands in for the signature of a transaction nobody said was sent. */
export const unansweredSignature = (type: NameTx['type'], name: string) =>
  `unanswered:${type}:${name}`;

/**
 * Keeps a transaction in the waiting list until a block has it, in place of
 * the same one still unanswered.
 */
export const trackTxAtom = atom(
  null,
  (_get, set, tx: NameTx, status: AdditionalFields['status'] = 'PENDING') => {
    set(pendingTxsAtom, (prev) => {
      const category = { ...prev[tx.type] };
      delete category[unansweredSignature(tx.type, tx.name)];
      category[tx.signature] = { ...tx, status };
      return { ...prev, [tx.type]: category };
    });
  }
);

/** Takes a transaction out of the waiting list. */
export const untrackTxAtom = atom(
  null,
  (_get, set, { type, signature }: Pick<NameTx, 'type' | 'signature'>) => {
    set(pendingTxsAtom, (prev) => {
      const category = { ...prev[type] };
      delete category[signature];
      const next = { ...prev, [type]: category };
      if (Object.keys(category).length === 0) delete next[type];
      return next;
    });
  }
);

/**
 * Bumped once a block has one of the account's transactions, so its names and
 * its primary one are read again: Core decides the primary one.
 */
export const namesVersionAtom = atom(0);

/** What a transaction changes in the lists once a block has it. */
export const applyTxAtom = atom(null, (_get, set, tx: NameTx) => {
  const own = (name: string) =>
    set(namesAtom, (names) =>
      names.some((item) => item.name === name)
        ? names
        : [...names, { name, owner: tx.creatorAddress }]
    );
  const offSale = () =>
    set(forSaleAtom, (list) => list.filter((item) => item.name !== tx.name));
  switch (tx.type) {
    case 'REGISTER_NAME':
      own(tx.name);
      break;
    case 'UPDATE_NAME':
      set(namesAtom, (names) =>
        names.map((item) =>
          item.name === tx.name
            ? { name: tx.newName, owner: tx.creatorAddress }
            : item
        )
      );
      // Core makes the new name the primary one when the old one was.
      set(primaryNameAtom, (name) => (name === tx.name ? tx.newName : name));
      break;
    case 'SELL_NAME':
      set(forSaleAtom, (list) => [
        { name: tx.name, salePrice: Number(tx.amount) },
        ...list.filter((item) => item.name !== tx.name),
      ]);
      break;
    case 'CANCEL_SELL_NAME':
      offSale();
      break;
    case 'BUY_NAME':
      offSale();
      own(tx.name);
      break;
  }
  set(namesVersionAtom, (n) => n + 1);
  // A name that changes hands, or is spelt anew, leaves its auction.
  set(auctionsVersionAtom, (n) => n + 1);
});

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

/** A gift's price is being sent back or looked for. Hub asks one thing at a time. */
export const giftBusyAtom = atom(false);

/** Names Hub is asking about: each has one request open at a time. */
export const askedNamesAtom = atom<ReadonlySet<string>>(new Set<string>());

/** Whether something is under way on a name: Hub's question, or a block. */
export const nameBusyAtom = atom((get) => {
  const asked = get(askedNamesAtom);
  const pendingTxs = get(pendingTxsAtom);
  return (name: string) => asked.has(name) || isNamePendingTx(name, pendingTxs);
});

/**
 * How many names a block is about to give the account. Core counts them for
 * the primary name's rules before it takes a later sale or rename of it.
 */
export const comingNamesAtom = atom((get) => {
  const own = new Set(get(namesAtom).map((item) => item.name));
  const { REGISTER_NAME = {}, BUY_NAME = {} } = get(pendingTxsAtom);
  const coming = [...Object.values(REGISTER_NAME), ...Object.values(BUY_NAME)]
    .filter((tx) => tx.status !== 'STUCK' && !own.has(tx.name))
    .map((tx) => tx.name);
  return new Set(coming).size;
});

/** Names the account registers or renames to, in lower case. */
export const namesOnTheirWayAtom = atom((get) => {
  const { REGISTER_NAME = {}, UPDATE_NAME = {} } = get(pendingTxsAtom);
  return new Set(
    [...Object.values(REGISTER_NAME), ...Object.values(UPDATE_NAME)]
      .filter((tx) => tx.status !== 'STUCK')
      .map((tx) =>
        (tx.type === 'UPDATE_NAME' ? tx.newName : tx.name).toLowerCase()
      )
  );
});

export const refreshAtom = atom(0);

/**
 * Bumped after this session starts or ends an auction, bids, or hands a name
 * over, and once a block has one of its transactions, so the lists and an open
 * auction read it again.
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
