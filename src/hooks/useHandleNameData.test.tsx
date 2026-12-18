import { render, waitFor } from '@testing-library/react';
import { createStore, Provider } from 'jotai';
import { describe, expect, it, vi } from 'vitest';
import { useHandleNameData } from './useHandleNameData';
import { FetchNamesProvider } from '../state/contexts/FetchNamesProvider';
import { PendingTxsProvider } from '../state/contexts/PendingTxsProvider';
import {
  namesAtom,
  pendingTxsAtom,
  PendingTxsState,
} from '../state/global/names';
import { mockFetchRoute, mockQortalRequest } from '../test/setup';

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
  callback: () => {},
});

describe('useHandleNameData', () => {
  it('clears pending registrations for names the account now owns', async () => {
    const store = createStore();
    store.set(pendingTxsAtom, {
      REGISTER_NAME: {
        a: registration('alice', 'a'),
        b: registration('bob', 'b'),
      },
    } as unknown as PendingTxsState);
    mockFetchRoute('/names/forsale', []);
    mockQortalRequest('GET_PRIMARY_NAME', 'alice');
    mockQortalRequest('GET_ACCOUNT_NAMES', [
      { name: 'alice', owner: 'QTestAddress' },
    ]);

    render(
      <Provider store={store}>
        <FetchNamesProvider>
          <PendingTxsProvider>
            <Loader />
          </PendingTxsProvider>
        </FetchNamesProvider>
      </Provider>
    );

    await waitFor(() => expect(store.get(namesAtom)).toHaveLength(1));
    expect(Object.keys(store.get(pendingTxsAtom).REGISTER_NAME ?? {})).toEqual([
      'b',
    ]);
  });
});
