import { act, render } from '@testing-library/react';
import { createStore, Provider } from 'jotai';
import { showError } from 'qapp-core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import '../../i18n/i18n';
import { PendingTxsProvider, TX_CHECK_INTERVAL } from './PendingTxsProvider';
import {
  forSaleAtom,
  isNamePendingTx,
  pendingTxsAtom,
  PendingTxsState,
} from '../global/names';
import { fetchCallsFor, mockFetchRoute } from '../../test/setup';

vi.mock('qapp-core', () =>
  import('../../test/qappCoreMock').then((m) => m.qappCoreModuleMock())
);

function setVisibility(state: DocumentVisibilityState) {
  Object.defineProperty(document, 'visibilityState', {
    value: state,
    configurable: true,
  });
  document.dispatchEvent(new Event('visibilitychange'));
}

const pendingSell = {
  SELL_NAME: {
    sig1: {
      type: 'SELL_NAME',
      name: 'alice',
      amount: '12.50000000',
      signature: 'sig1',
      timestamp: Date.now(),
      status: 'PENDING',
    },
  },
} as unknown as PendingTxsState;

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
    mockFetchRoute('/transactions/unconfirmed', []);
    mockFetchRoute('/names/', { error: 401, message: 'name unknown' });
  });
  afterEach(() => vi.useRealTimers());

  it('checks nothing while nothing is pending', async () => {
    renderProvider(createStore());
    await act(async () => {
      await vi.advanceTimersByTimeAsync(TX_CHECK_INTERVAL * 3);
    });
    expect(fetchCallsFor('/transactions/signature/')).toEqual([]);
  });

  it('drops a transaction once it is in a block, and changes the lists', async () => {
    const store = createStore();
    store.set(pendingTxsAtom, pendingSell);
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
    expect(store.get(forSaleAtom)).toEqual([]);

    confirmed = true;
    await act(async () => {
      await vi.advanceTimersByTimeAsync(TX_CHECK_INTERVAL);
    });
    expect(store.get(forSaleAtom)).toEqual([
      { name: 'alice', salePrice: 12.5 },
    ]);
    expect(store.get(pendingTxsAtom)).toEqual({});

    // Nothing left to check.
    await act(async () => {
      await vi.advanceTimersByTimeAsync(TX_CHECK_INTERVAL * 2);
    });
    expect(fetchCallsFor('/transactions/signature/')).toHaveLength(2);
  });

  it('waits while the tab is hidden', async () => {
    const store = createStore();
    store.set(pendingTxsAtom, pendingSell);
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

describe('what waits for a block', () => {
  const ME = 'QTestAddress';
  const HOUR = 60 * 60_000;
  /**
   * The node: what was sent, by signature (`blockHeight` once a block has
   * it), who owns what, what is on sale, and when its last block was made.
   */
  let waiting: Record<string, { signature: string; blockHeight?: number }>;
  let owners: Record<string, string>;
  let prices: Record<string, string>;
  let lastBlock: () => number;
  const tx = (type: string, name: string, extra: object = {}) => ({
    type,
    name,
    signature: `sig-${name}`,
    creatorAddress: ME,
    timestamp: Date.now(),
    ...extra,
  });
  /** Lets time pass in steps, so that React draws in between. */
  const wait = async (ms: number, step = TX_CHECK_INTERVAL) => {
    for (let left = ms; left > 0; left -= step)
      await act(async () => {
        await vi.advanceTimersByTimeAsync(Math.min(step, left));
      });
  };
  const names = (store: ReturnType<typeof createStore>) =>
    Object.values(store.get(pendingTxsAtom)).flatMap((txs) =>
      Object.values(txs).map((item) => `${item.type} ${item.name}`)
    );
  const said = () => vi.mocked(showError).mock.calls.map((call) => call[0]);
  const holds = (store: ReturnType<typeof createStore>, name: string) =>
    isNamePendingTx(name, store.get(pendingTxsAtom));

  beforeEach(() => {
    vi.useFakeTimers({ now: Date.UTC(2026, 11, 28, 18) });
    vi.mocked(showError).mockClear();
    vi.spyOn(console, 'error').mockImplementation(() => {});
    setVisibility('visible');
    waiting = {};
    owners = {};
    prices = {};
    lastBlock = Date.now;
    mockFetchRoute('/transactions/unconfirmed', () =>
      Object.values(waiting).filter((item) => !item.blockHeight)
    );
    mockFetchRoute('/blocks/last', () => ({ timestamp: lastBlock() }));
    mockFetchRoute('/transactions/signature/', (url) => {
      const found = waiting[url.pathname.split('/').pop() ?? ''];
      return (
        found ??
        new Response(
          JSON.stringify({ error: 311, message: 'transaction unknown' }),
          { status: 404 }
        )
      );
    });
    mockFetchRoute('/names/', (url) => {
      const name = decodeURIComponent(url.pathname.slice('/names/'.length));
      return owners[name]
        ? {
            name,
            owner: owners[name],
            isForSale: name in prices,
            salePrice: prices[name] ?? null,
          }
        : { error: 401, message: 'name unknown' };
    });
  });
  afterEach(() => vi.useRealTimers());

  const open = () => {
    const store = createStore();
    renderProvider(store);
    return store;
  };

  it('is still known after a reload, without what others sent', async () => {
    waiting = {
      'sig-newname': tx('REGISTER_NAME', 'newname'),
      'sig-theirs': tx('REGISTER_NAME', 'theirs', { creatorAddress: 'QOther' }),
    };
    const store = open();
    await wait(100);
    expect(names(store)).toEqual(['REGISTER_NAME newname']);
    expect(fetchCallsFor('/transactions/unconfirmed')).toEqual([
      '/transactions/unconfirmed?txType=REGISTER_NAME&txType=UPDATE_NAME&txType=SELL_NAME&txType=CANCEL_SELL_NAME&txType=BUY_NAME',
    ]);
  });

  it('includes what somebody else sent for the account meanwhile', async () => {
    const store = open();
    await wait(100);
    expect(names(store)).toEqual([]);
    // The sale the account signed for a gift, sent by its recipient.
    waiting = { 'sig-gift': tx('SELL_NAME', 'gift', { amount: '1.00000000' }) };
    await wait(2 * 60_000);
    expect(names(store)).toEqual(['SELL_NAME gift']);
  });

  it('is given up a day later, when Core takes it into no block any more', async () => {
    waiting = { 'sig-bob': tx('UPDATE_NAME', 'bob', { newName: 'robert' }) };
    owners = { bob: ME };
    const store = open();
    await wait(100);
    // Some node doesn't know it for now: that is no reason yet.
    waiting = {};
    await wait(HOUR);
    expect(names(store)).toEqual(['UPDATE_NAME bob']);
    expect(said()).toEqual([]);
    await wait(24 * HOUR);
    expect(names(store)).toEqual([]);
    expect(said()).toEqual([
      "It didn't go through, and cost nothing: renaming bob to robert. You can try again",
    ]);
  });

  describe('while the node is behind, as after two days switched off', () => {
    /** Bought right before that. */
    const purchase = () =>
      tx('BUY_NAME', 'bob', {
        seller: 'QSeller',
        amount: '5.00000000',
        timestamp: Date.now() - 48 * HOUR,
      });
    beforeEach(() => {
      waiting = { 'sig-bob': purchase() };
      owners = { bob: 'QSeller' };
      prices = { bob: '5.00000000' };
    });

    it("isn't given up before the node has the blocks of its day", async () => {
      const off = Date.now() - 48 * HOUR;
      lastBlock = () => off;
      const store = open();
      await wait(HOUR);
      expect(names(store)).toEqual(['BUY_NAME bob']);
      expect(said()).toEqual([]);

      lastBlock = Date.now;
      waiting['sig-bob'] = { ...waiting['sig-bob'], blockHeight: 42 };
      await wait(TX_CHECK_INTERVAL);
      expect(names(store)).toEqual([]);
      expect(said()).toEqual([]);
    });

    it('is found in a block that comes in while the node is asked', async () => {
      lastBlock = () => {
        waiting['sig-bob'] = { ...waiting['sig-bob'], blockHeight: 42 };
        return Date.now();
      };
      const store = open();
      await wait(2 * TX_CHECK_INTERVAL);
      expect(names(store)).toEqual([]);
      expect(said()).toEqual([]);
    });
  });

  it('holds its name back for an hour at most, also after a reload', async () => {
    waiting = { 'sig-bob': tx('CANCEL_SELL_NAME', 'bob') };
    owners = { bob: ME };
    const store = open();
    await wait(50 * 60_000);
    expect(holds(store, 'bob')).toBe(true);
    await wait(12 * 60_000);
    expect(holds(store, 'bob')).toBe(false);
    // It may still get into a block, so it stays in the list.
    expect(names(store)).toEqual(['CANCEL_SELL_NAME bob']);
    expect(said()).toEqual([]);

    const later = open();
    await wait(100);
    expect(names(later)).toEqual(['CANCEL_SELL_NAME bob']);
    expect(holds(later, 'bob')).toBe(false);

    waiting['sig-bob'] = { ...waiting['sig-bob'], blockHeight: 42 };
    await wait(TX_CHECK_INTERVAL);
    expect(names(later)).toEqual([]);
  });

  it('says when a name is no longer on sale at the price of its purchase', async () => {
    waiting = {
      'sig-bob': tx('BUY_NAME', 'bob', {
        seller: 'QSeller',
        amount: '5.00000000',
      }),
    };
    owners = { bob: 'QSeller' };
    prices = { bob: '5.00000000' };
    const store = open();
    await wait(2 * TX_CHECK_INTERVAL);
    expect(holds(store, 'bob')).toBe(true);

    prices = { bob: '6.00000000' };
    await wait(3 * TX_CHECK_INTERVAL);
    expect(said()).toEqual([
      "Your purchase of bob can't go through now: it's no longer on sale at 5 QORT. If it is again within a day, the purchase still goes through",
    ]);
    // It can be bought at the new price: only one of the two can succeed.
    expect(holds(store, 'bob')).toBe(false);
    expect(names(store)).toEqual(['BUY_NAME bob']);

    // The seller takes it back.
    prices = { bob: '5.00000000' };
    await wait(TX_CHECK_INTERVAL);
    expect(holds(store, 'bob')).toBe(true);
    expect(said()).toHaveLength(1);
  });

  it.each([
    ['BUY_NAME', { seller: 'QSeller', amount: '5.00000000' }, 'buying bob'],
    ['REGISTER_NAME', {}, 'registering bob'],
    ['CANCEL_SELL_NAME', {}, 'removing bob from sale'],
  ])('ends when somebody else has the name: %s', async (type, extra, what) => {
    waiting = { 'sig-bob': tx(type, 'bob', extra) };
    if (type === 'BUY_NAME') {
      owners = { bob: 'QSeller' };
      prices = { bob: '5.00000000' };
    }
    if (type === 'CANCEL_SELL_NAME') owners = { bob: ME };
    const store = open();
    await wait(5 * 60_000);
    expect(names(store)).toEqual([`${type} bob`]);

    owners = { bob: 'QOther' };
    await wait(TX_CHECK_INTERVAL);
    expect(names(store)).toEqual([]);
    expect(said()).toEqual([
      `It didn't go through, and cost nothing: ${what}. Someone else has bob now`,
    ]);
    // The node keeps it for a day: it doesn't come back into the list.
    await wait(HOUR);
    expect(names(store)).toEqual([]);
    expect(said()).toHaveLength(1);
  });

  it('ends when somebody else has the new name of a rename', async () => {
    waiting = { 'sig-bob': tx('UPDATE_NAME', 'bob', { newName: 'robert' }) };
    owners = { bob: ME, robert: 'QOther' };
    const store = open();
    await wait(2 * TX_CHECK_INTERVAL);
    expect(names(store)).toEqual([]);
    expect(said()).toEqual([
      "It didn't go through, and cost nothing: renaming bob to robert. Someone else has robert now",
    ]);
  });

  it('stays while the node is away', async () => {
    waiting = { 'sig-bob': tx('BUY_NAME', 'bob', { seller: 'QSeller' }) };
    const store = open();
    await wait(100);
    for (const route of ['/transactions/', '/names/'])
      mockFetchRoute(route, () => new Response('', { status: 503 }));
    mockFetchRoute('/transactions/unconfirmed', () => {
      throw new Error('Failed to fetch');
    });
    mockFetchRoute('/transactions/signature/', () => {
      throw new Error('Failed to fetch');
    });
    await wait(48 * HOUR, 10 * TX_CHECK_INTERVAL);
    expect(names(store)).toEqual(['BUY_NAME bob']);
    expect(said()).toEqual([]);
  });
});
