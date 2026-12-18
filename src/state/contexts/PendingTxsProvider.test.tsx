import { act, render } from '@testing-library/react';
import { createStore, Provider } from 'jotai';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PendingTxsProvider, TX_CHECK_INTERVAL } from './PendingTxsProvider';
import { pendingTxsAtom, PendingTxsState } from '../global/names';
import { fetchCallsFor, mockFetchRoute } from '../../test/setup';

function setVisibility(state: DocumentVisibilityState) {
  Object.defineProperty(document, 'visibilityState', {
    value: state,
    configurable: true,
  });
  document.dispatchEvent(new Event('visibilitychange'));
}

const pendingSell = (callback: () => void) =>
  ({
    SELL_NAME: {
      sig1: {
        type: 'SELL_NAME',
        name: 'alice',
        signature: 'sig1',
        timestamp: 1,
        status: 'PENDING',
        callback,
      },
    },
  }) as unknown as PendingTxsState;

const renderProvider = (store: ReturnType<typeof createStore>) =>
  render(
    <Provider store={store}>
      <PendingTxsProvider>{null}</PendingTxsProvider>
    </Provider>
  );

describe('PendingTxsProvider', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    setVisibility('visible');
  });
  afterEach(() => vi.useRealTimers());

  it('checks nothing while nothing is pending', async () => {
    renderProvider(createStore());
    await act(async () => {
      await vi.advanceTimersByTimeAsync(TX_CHECK_INTERVAL * 3);
    });
    expect(fetchCallsFor('/transactions/signature/')).toEqual([]);
  });

  it('drops a transaction once it is in a block and runs its callback', async () => {
    const store = createStore();
    const callback = vi.fn();
    store.set(pendingTxsAtom, pendingSell(callback));
    let confirmed = false;
    mockFetchRoute('/transactions/signature/', () =>
      confirmed ? { signature: 'sig1', blockHeight: 42 } : { signature: 'sig1' }
    );
    renderProvider(store);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(TX_CHECK_INTERVAL);
    });
    expect(fetchCallsFor('/transactions/signature/')).toEqual([
      '/transactions/signature/sig1',
    ]);
    expect(callback).not.toHaveBeenCalled();

    confirmed = true;
    await act(async () => {
      await vi.advanceTimersByTimeAsync(TX_CHECK_INTERVAL);
    });
    expect(callback).toHaveBeenCalledOnce();
    expect(store.get(pendingTxsAtom)).toEqual({});

    // Nothing left to check.
    await act(async () => {
      await vi.advanceTimersByTimeAsync(TX_CHECK_INTERVAL * 2);
    });
    expect(fetchCallsFor('/transactions/signature/')).toHaveLength(2);
  });

  it('waits while the tab is hidden', async () => {
    const store = createStore();
    store.set(
      pendingTxsAtom,
      pendingSell(() => {})
    );
    mockFetchRoute('/transactions/signature/', { signature: 'sig1' });
    renderProvider(store);
    act(() => setVisibility('hidden'));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(TX_CHECK_INTERVAL * 3);
    });
    expect(fetchCallsFor('/transactions/signature/')).toEqual([]);
    await act(async () => {
      setVisibility('visible');
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(fetchCallsFor('/transactions/signature/')).toHaveLength(1);
  });
});
