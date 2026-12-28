import { render, waitFor } from '@testing-library/react';
import { createStore, Provider } from 'jotai';
import { describe, expect, it, vi } from 'vitest';
import { useHandleNameData } from './useHandleNameData';
import { PendingTxsProvider } from '../state/contexts/PendingTxsProvider';
import {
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

const Loader = () => {
  useHandleNameData();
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
