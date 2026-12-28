import { act, render, waitFor } from '@testing-library/react';
import { createStore, Provider } from 'jotai';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FOR_SALE_REFRESH_MS, useHandleNameData } from './useHandleNameData';
import {
  PendingTxsProvider,
  TX_CHECK_INTERVAL,
} from '../state/contexts/PendingTxsProvider';
import {
  balanceAtom,
  forSaleAtom,
  forSaleStatusAtom,
  namesAtom,
  namesStatusAtom,
  pendingTxsAtom,
  PendingTxsState,
  primaryNameAtom,
} from '../state/global/names';
import {
  fetchCallsFor,
  mockFetchRoute,
  mockQortalRequest,
} from '../test/setup';

vi.mock('qapp-core', () =>
  import('../test/qappCoreMock').then((m) => m.qappCoreModuleMock())
);

let actions: ReturnType<typeof useHandleNameData>;
const Loader = () => {
  actions = useHandleNameData();
  return null;
};

const registration = (name: string, signature: string) => ({
  type: 'REGISTER_NAME' as const,
  name,
  signature,
  timestamp: 1,
  status: 'PENDING' as const,
});

const renderLoader = (store: ReturnType<typeof createStore>) =>
  render(
    <Provider store={store}>
      <PendingTxsProvider>
        <Loader />
      </PendingTxsProvider>
    </Provider>
  );

describe('useHandleNameData', () => {
  it('loads the market and the account names and marks both ready', async () => {
    const store = createStore();
    mockFetchRoute('/names/forsale', [{ name: 'bob', salePrice: 5 }]);
    mockFetchRoute('/names/primary/', { name: 'alice' });
    mockQortalRequest('GET_ACCOUNT_NAMES', [
      { name: 'alice', owner: 'QTestAddress' },
    ]);
    renderLoader(store);
    await waitFor(() => expect(store.get(forSaleStatusAtom)).toBe('ready'));
    expect(store.get(forSaleAtom)).toEqual([{ name: 'bob', salePrice: 5 }]);
    await waitFor(() => expect(store.get(namesStatusAtom)).toBe('ready'));
  });

  it('marks a first load that fails as an error', async () => {
    const store = createStore();
    vi.spyOn(console, 'error').mockImplementation(() => {});
    mockFetchRoute('/names/forsale', () => new Response('', { status: 503 }));
    mockFetchRoute('/names/primary/', { name: 'alice' });
    mockQortalRequest('GET_ACCOUNT_NAMES', () => {
      throw new Error('Hub refused');
    });
    renderLoader(store);
    await waitFor(() => expect(store.get(forSaleStatusAtom)).toBe('error'));
    await waitFor(() => expect(store.get(namesStatusAtom)).toBe('error'));
    expect(store.get(forSaleAtom)).toEqual([]);
  });

  it('clears pending registrations for names the account now owns', async () => {
    const store = createStore();
    store.set(pendingTxsAtom, {
      REGISTER_NAME: {
        a: registration('alice', 'a'),
        b: registration('bob', 'b'),
      },
    } as unknown as PendingTxsState);
    mockFetchRoute('/names/forsale', []);
    mockFetchRoute('/names/primary/', { name: 'alice' });
    mockQortalRequest('GET_ACCOUNT_NAMES', [
      { name: 'alice', owner: 'QTestAddress' },
    ]);

    renderLoader(store);

    await waitFor(() => expect(store.get(namesAtom)).toHaveLength(1));
    expect(Object.keys(store.get(pendingTxsAtom).REGISTER_NAME ?? {})).toEqual([
      'b',
    ]);
  });

  it("takes the node's primary name, not the name chosen in Hub", async () => {
    const store = createStore();
    mockFetchRoute('/names/forsale', []);
    mockFetchRoute('/names/primary/', { name: 'alice', owner: 'QTestAddress' });
    // Hub answers this with the name picked in its account menu.
    mockQortalRequest('GET_PRIMARY_NAME', 'bob');
    mockQortalRequest('GET_ACCOUNT_NAMES', [
      { name: 'alice', owner: 'QTestAddress' },
      { name: 'bob', owner: 'QTestAddress' },
    ]);
    renderLoader(store);
    await waitFor(() => expect(store.get(primaryNameAtom)).toBe('alice'));
    expect(fetchCallsFor('/names/primary/')).toEqual([
      '/names/primary/QTestAddress',
    ]);
  });
});

describe('the names, read again while the app is open', () => {
  /** The account as the node has it now. */
  let owned: string[];
  let primary: string;
  let down: boolean;
  const store = () => {
    const made = createStore();
    renderLoader(made);
    return made;
  };
  const wait = (ms: number) =>
    act(async () => {
      await vi.advanceTimersByTimeAsync(ms);
    });
  /** Null: the node doesn't answer for it. */
  let balance: string | null;
  const shown = (made: ReturnType<typeof createStore>) => ({
    names: made.get(namesAtom).map((item) => item.name),
    primary: made.get(primaryNameAtom),
    status: made.get(namesStatusAtom),
  });

  beforeEach(() => {
    vi.useFakeTimers();
    vi.spyOn(console, 'error').mockImplementation(() => {});
    owned = [];
    primary = '';
    down = false;
    balance = '250.5';
    mockFetchRoute(
      '/addresses/balance/QTestAddress',
      () => balance ?? new Response('', { status: 500 })
    );
    mockFetchRoute('/names/forsale', []);
    mockFetchRoute('/names/primary/', () =>
      down
        ? new Response('', { status: 500 })
        : primary
          ? { name: primary }
          : {}
    );
    mockQortalRequest('GET_ACCOUNT_NAMES', () => {
      if (down) throw new Error('Failed to fetch');
      return owned.map((name) => ({ name, owner: 'QTestAddress' }));
    });
  });
  afterEach(() => vi.useRealTimers());

  it('a first name is the primary one as soon as its block is there', async () => {
    const made = store();
    await wait(100);
    expect(shown(made)).toEqual({ names: [], primary: '', status: 'ready' });

    act(() =>
      made.set(pendingTxsAtom, {
        REGISTER_NAME: {
          a: { ...registration('alice', 'a'), creatorAddress: 'QTestAddress' },
        },
      } as unknown as PendingTxsState)
    );
    mockFetchRoute('/transactions/signature/', { blockHeight: 42 });
    owned = ['alice'];
    primary = 'alice';
    await wait(TX_CHECK_INTERVAL + 100);
    expect(shown(made)).toEqual({
      names: ['alice'],
      primary: 'alice',
      status: 'ready',
    });
  });

  it('a name sold meanwhile leaves the list within two minutes', async () => {
    owned = ['alice', 'spare'];
    primary = 'alice';
    const made = store();
    await wait(100);
    expect(shown(made).names).toEqual(['alice', 'spare']);
    owned = ['alice'];
    await wait(FOR_SALE_REFRESH_MS + 100);
    expect(shown(made).names).toEqual(['alice']);
  });

  it('keeps what it has while the node is away', async () => {
    owned = ['alice'];
    primary = 'alice';
    const made = store();
    await wait(100);
    down = true;
    await wait(3 * FOR_SALE_REFRESH_MS);
    expect(shown(made)).toEqual({
      names: ['alice'],
      primary: 'alice',
      status: 'ready',
    });
  });

  it("a balance the node couldn't give is not 0, and is asked for again soon", async () => {
    balance = null;
    const made = store();
    const value = () => made.get(balanceAtom)?.value;
    await wait(100);
    expect(value()).toBeUndefined();
    balance = '250.5';
    await wait(15_000);
    expect(value()).toBe(250.5);
    balance = null;
    await wait(3 * FOR_SALE_REFRESH_MS);
    expect(value()).toBe(250.5);
    balance = '7';
    await wait(3 * FOR_SALE_REFRESH_MS);
    expect(value()).toBe(7);
  });

  it('Try again reads the primary name too', async () => {
    down = true;
    const made = store();
    await wait(100);
    expect(shown(made)).toEqual({ names: [], primary: '', status: 'error' });
    down = false;
    owned = ['alice'];
    primary = 'alice';
    await act(() => actions.reloadMyNames());
    expect(shown(made)).toEqual({
      names: ['alice'],
      primary: 'alice',
      status: 'ready',
    });
  });
});
