import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createStore, Provider } from 'jotai';
import { showError, showSuccess } from 'qapp-core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import '../i18n/i18n';
import { resetNamesApiCaches } from '../api/names';
import {
  applyTxAtom,
  forSaleAtom,
  namesAtom,
  pendingTxsAtom,
  type PendingTxsState,
  type TransactionCategory,
} from '../state/global/names';
import {
  mockFetchRoute,
  mockQortalRequest,
  qortalCalls,
  qortalCallsFor,
} from '../test/setup';
import { useNameSale } from './useNameSale';

vi.mock('qapp-core', () =>
  import('../test/qappCoreMock').then((m) => m.qappCoreModuleMock())
);

function Harness({
  primaryName = '',
  totalNames = 1,
  onResult = () => {},
}: {
  primaryName?: string;
  totalNames?: number;
  onResult?: (sent: boolean) => void;
}) {
  const sale = useNameSale();
  return (
    <>
      <button
        onClick={() =>
          sale.sell('alice', primaryName, totalNames).then(onResult)
        }
      >
        sell alice
      </button>
      <button onClick={() => sale.cancel('alice').then(onResult)}>
        take alice off sale
      </button>
      <button onClick={() => sale.buy('bob').then(onResult)}>buy bob</button>
      {sale.dialogs}
    </>
  );
}

function setup(props: Parameters<typeof Harness>[0] = {}) {
  const store = createStore();
  render(
    <Provider store={store}>
      <Harness {...props} />
    </Provider>
  );
  return store;
}

/** Changes the lists as they do once a block has the transaction. */
function confirm(
  store: ReturnType<typeof createStore>,
  type: TransactionCategory
) {
  const txs = Object.values(store.get(pendingTxsAtom)[type] ?? {});
  expect(txs).toHaveLength(1);
  store.set(applyTxAtom, txs[0]);
}

beforeEach(() => {
  resetNamesApiCaches();
  vi.mocked(showError).mockClear();
  mockFetchRoute('/transactions/unitfee', '1000000');
});

describe('selling a name', () => {
  it('asks for a price, then sends SELL_NAME and lists it once confirmed', async () => {
    mockQortalRequest('SELL_NAME', (req) => ({
      signature: 'sig1',
      type: 'SELL_NAME',
      name: req.nameForSale,
      amount: req.salePrice,
      creatorAddress: 'QTestAddress',
    }));
    const onResult = vi.fn();
    const store = setup({ onResult });
    await userEvent.click(screen.getByRole('button', { name: 'sell alice' }));
    await userEvent.type(
      await screen.findByPlaceholderText('Choose selling price'),
      '12.5'
    );
    await userEvent.click(screen.getByRole('button', { name: 'Continue' }));
    await waitFor(() => expect(onResult).toHaveBeenCalledWith(true));
    expect(qortalCalls).toContainEqual({
      action: 'SELL_NAME',
      nameForSale: 'alice',
      salePrice: 12.5,
    });
    confirm(store, 'SELL_NAME');
    expect(store.get(forSaleAtom)).toEqual([
      { name: 'alice', salePrice: 12.5 },
    ]);
  });

  it('refuses the primary name while the account owns others', async () => {
    const onResult = vi.fn();
    setup({ primaryName: 'alice', totalNames: 2, onResult });
    await userEvent.click(screen.getByRole('button', { name: 'sell alice' }));
    await waitFor(() => expect(onResult).toHaveBeenCalledWith(false));
    expect(showError).toHaveBeenCalledWith(
      'Cannot sell primary name while having other names'
    );
    expect(qortalCalls).toEqual([]);
  });

  // Core takes the other one first, and then no block takes the sale.
  it.each(['REGISTER_NAME', 'BUY_NAME'] as const)(
    'refuses the primary name while a second one is on its way: %s',
    async (type) => {
      const onResult = vi.fn();
      const store = setup({ primaryName: 'alice', totalNames: 1, onResult });
      store.set(namesAtom, [{ name: 'alice', owner: 'QTestAddress' }]);
      store.set(pendingTxsAtom, {
        [type]: {
          sig: { type, name: 'bob', signature: 'sig', status: 'PENDING' },
        },
      } as unknown as PendingTxsState);
      await userEvent.click(screen.getByRole('button', { name: 'sell alice' }));
      await waitFor(() => expect(onResult).toHaveBeenCalledWith(false));
      expect(showError).toHaveBeenCalledWith(
        'Cannot sell primary name while having other names'
      );
      expect(qortalCalls).toEqual([]);
    }
  );

  it('warns before selling the primary name when it is the only one', async () => {
    mockQortalRequest('SELL_NAME', { signature: 'sig1', name: 'alice' });
    setup({ primaryName: 'alice', totalNames: 1 });
    await userEvent.click(screen.getByRole('button', { name: 'sell alice' }));
    expect(
      await screen.findByText('Caution when selling your primary name')
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        'alice is your only name: once it is sold, your account has no name.'
      )
    ).toBeInTheDocument();
    const stays = screen.getByRole('region', {
      name: 'What stays with this account',
    });
    expect(stays).toHaveTextContent('Your password, QORT, level and groups.');
    expect(screen.getByRole('alert')).toHaveTextContent(
      /^If you are an admin of a private group, selling this name will remove your group keys.+If you are the group's only admin, make another member an admin first/
    );
    // Its text is longer than a small phone: keys can scroll it.
    expect(stays.closest('[tabindex="0"]')).not.toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Continue' }));
    await userEvent.type(
      await screen.findByPlaceholderText('Choose selling price'),
      '3'
    );
    await userEvent.click(screen.getByRole('button', { name: 'Continue' }));
    await waitFor(() =>
      expect(qortalCalls).toContainEqual({
        action: 'SELL_NAME',
        nameForSale: 'alice',
        salePrice: 3,
      })
    );
  });

  it('sends nothing and reports nothing when the dialog is cancelled', async () => {
    const onResult = vi.fn();
    setup({ onResult });
    await userEvent.click(screen.getByRole('button', { name: 'sell alice' }));
    await userEvent.click(
      await screen.findByRole('button', { name: 'Cancel' })
    );
    await waitFor(() => expect(onResult).toHaveBeenCalledWith(false));
    expect(qortalCalls).toEqual([]);
    expect(showError).not.toHaveBeenCalled();
  });
});

describe('taking a name off sale', () => {
  it('sends CANCEL_SELL_NAME and removes the listing once confirmed', async () => {
    mockQortalRequest('CANCEL_SELL_NAME', {
      signature: 'sig2',
      type: 'CANCEL_SELL_NAME',
      name: 'alice',
    });
    const store = setup();
    store.set(forSaleAtom, [
      { name: 'alice', salePrice: 5 },
      { name: 'carol', salePrice: 7 },
    ]);
    await userEvent.click(
      screen.getByRole('button', { name: 'take alice off sale' })
    );
    await waitFor(() =>
      expect(qortalCalls).toEqual([
        { action: 'CANCEL_SELL_NAME', nameForSale: 'alice' },
      ])
    );
    confirm(store, 'CANCEL_SELL_NAME');
    expect(store.get(forSaleAtom).map((n) => n.name)).toEqual(['carol']);
  });
});

describe('buying a name', () => {
  it('sends BUY_NAME with the name only, and moves it to my names once confirmed', async () => {
    mockQortalRequest('BUY_NAME', {
      signature: 'sig3',
      type: 'BUY_NAME',
      name: 'bob',
      creatorAddress: 'QTestAddress',
    });
    const store = setup();
    store.set(forSaleAtom, [{ name: 'bob', salePrice: 9 }]);
    await userEvent.click(screen.getByRole('button', { name: 'buy bob' }));
    await waitFor(() =>
      expect(qortalCalls).toEqual([{ action: 'BUY_NAME', nameForSale: 'bob' }])
    );
    confirm(store, 'BUY_NAME');
    expect(store.get(forSaleAtom)).toEqual([]);
    expect(store.get(namesAtom)).toEqual([
      { name: 'bob', owner: 'QTestAddress' },
    ]);
  });
});

describe('an approval after 40 seconds', () => {
  beforeEach(() => vi.useFakeTimers({ shouldAdvanceTime: true }));
  afterEach(() => vi.useRealTimers());

  it.each([
    ['CANCEL_SELL_NAME', 'take alice off sale', 'alice'],
    ['BUY_NAME', 'buy bob', 'bob'],
  ] as const)('%s: it was sent', async (action, button, name) => {
    mockQortalRequest(
      action,
      () =>
        new Promise((resolve) =>
          setTimeout(
            () =>
              resolve({
                type: action,
                signature: 'slow',
                name,
                creatorAddress: 'QTestAddress',
                timestamp: Date.now(),
              }),
            40_000
          )
        )
    );
    const onResult = vi.fn();
    const store = setup({ onResult });
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    await user.click(screen.getByRole('button', { name: button }));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(45_000);
    });
    expect(showError).not.toHaveBeenCalled();
    expect(onResult).toHaveBeenCalledWith(true);
    expect(Object.keys(store.get(pendingTxsAtom)[action] ?? {})).toEqual([
      'slow',
    ]);
  });
});

describe('one request at a time for a name', () => {
  it('sends no second one while Hub is still asking about the first', async () => {
    let answer: (tx: object) => void = () => {};
    mockQortalRequest(
      'CANCEL_SELL_NAME',
      () => new Promise((resolve) => (answer = resolve))
    );
    mockQortalRequest('BUY_NAME', { signature: 'sig-bob', name: 'bob' });
    const onResult = vi.fn();
    setup({ onResult });
    const cancel = screen.getByRole('button', { name: 'take alice off sale' });
    await userEvent.click(cancel);
    await userEvent.click(cancel);
    await waitFor(() => expect(onResult).toHaveBeenCalledWith(false));
    expect(qortalCallsFor('CANCEL_SELL_NAME')).toHaveLength(1);
    // Another name can be bought meanwhile.
    await userEvent.click(screen.getByRole('button', { name: 'buy bob' }));
    await waitFor(() => expect(qortalCallsFor('BUY_NAME')).toHaveLength(1));

    await act(async () => answer({ signature: 'sig-alice', name: 'alice' }));
    await userEvent.click(cancel);
    expect(qortalCallsFor('CANCEL_SELL_NAME')).toHaveLength(2);
  });

  it("says that it was sent, and doesn't call it done", async () => {
    mockQortalRequest('BUY_NAME', { signature: 'sig-bob', name: 'bob' });
    vi.mocked(showSuccess).mockClear();
    setup();
    await userEvent.click(screen.getByRole('button', { name: 'buy bob' }));
    await waitFor(() =>
      expect(showSuccess).toHaveBeenCalledWith(
        'Sent: buying bob. Confirmed with the next block, usually within a minute or two'
      )
    );
  });
});

describe('an action Hub refuses', () => {
  const refuse = (error: unknown) => () => {
    throw error;
  };

  it("shows Hub's reason", async () => {
    // Hub answers an app with an object, never with an Error.
    mockQortalRequest(
      'BUY_NAME',
      refuse({ error: 'Name is not for sale', message: 'Name is not for sale' })
    );
    const onResult = vi.fn();
    const store = setup({ onResult });
    await userEvent.click(screen.getByRole('button', { name: 'buy bob' }));
    await waitFor(() => expect(onResult).toHaveBeenCalledWith(false));
    expect(showError).toHaveBeenCalledWith(
      'Unable to purchase name: Name is not for sale'
    );
    expect(store.get(pendingTxsAtom)).toEqual({});
  });

  it('says nothing when the person refused it', async () => {
    mockQortalRequest('BUY_NAME', refuse({ error: 'User declined request' }));
    const onResult = vi.fn();
    setup({ onResult });
    await userEvent.click(screen.getByRole('button', { name: 'buy bob' }));
    await waitFor(() => expect(onResult).toHaveBeenCalledWith(false));
    expect(showError).not.toHaveBeenCalled();
  });
});
