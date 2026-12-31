import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createStore, Provider } from 'jotai';
import { showError } from 'qapp-core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import '../i18n/i18n';
import { resetNamesApiCaches } from '../api/names';
import {
  balanceAtom,
  forSaleAtom,
  pendingTxsAtom,
  primaryNameAtom,
} from '../state/global/names';
import {
  mockFetchRoute,
  mockQortalRequest,
  qortalCallsFor,
} from '../test/setup';
import { PendingTxsProvider } from '../state/contexts/PendingTxsProvider';
import { PendingTxsList } from './PendingTxsList';
import RegisterName from './RegisterName';

vi.mock('qapp-core', () =>
  import('../test/qappCoreMock').then((m) => m.qappCoreModuleMock())
);

function renderRegister(
  options: {
    primary?: string;
    forSale?: string[];
    /** Null: not known yet. */
    balance?: number | null;
  } = {}
) {
  const store = createStore();
  const { balance = 100 } = options;
  store.set(
    balanceAtom,
    balance === null ? null : { address: 'QTestAddress', value: balance }
  );
  store.set(primaryNameAtom, options.primary ?? '');
  store.set(
    forSaleAtom,
    (options.forSale ?? []).map((name) => ({ name, salePrice: 5 }))
  );
  render(
    <Provider store={store}>
      <RegisterName />
    </Provider>
  );
  return store;
}

async function openDialog() {
  await userEvent.click(screen.getByRole('button', { name: 'New name' }));
  return screen.getByRole('dialog');
}

beforeEach(() => {
  resetNamesApiCaches();
  mockFetchRoute('/transactions/unitfee', '125000000');
  // Core matches names by their reduced form, so ALICE finds alice.
  mockFetchRoute('/names/', (url) => {
    const name = decodeURIComponent(url.pathname.slice('/names/'.length));
    return name.toLowerCase() === 'alice'
      ? { name: 'alice', owner: 'QOtherAddress' }
      : { error: 401, message: 'name unknown' };
  });
});

describe('Register a name', () => {
  it('shows the rules, the fee and the balance before anything is typed', async () => {
    renderRegister();
    const dialog = await openDialog();
    expect(
      within(dialog).getByText(
        '3 to 40 characters. Names that look alike count as the same name.'
      )
    ).toBeInTheDocument();
    expect(within(dialog).getByTestId('name-bytes')).toHaveTextContent('0/40');
    expect(within(dialog).getByText('Transaction fee')).toBeInTheDocument();
    expect(
      await within(dialog).findByText(`${(1.25).toLocaleString()} QORT`)
    ).toBeInTheDocument();
    expect(within(dialog).getByText('Your balance')).toBeInTheDocument();
    expect(within(dialog).getByText('100 QORT')).toBeInTheDocument();
    expect(
      within(dialog).getByRole('button', { name: 'Register name' })
    ).toBeDisabled();
  });

  it('counts bytes the way Core does', async () => {
    renderRegister();
    const dialog = await openDialog();
    await userEvent.type(
      within(dialog).getByLabelText('Choose a name'),
      'José'
    );
    expect(within(dialog).getByTestId('name-bytes')).toHaveTextContent('5/40');
    expect(within(dialog).getByText(/Core counts bytes/)).toBeInTheDocument();
  });

  it('says when a look-alike of the name is taken', async () => {
    renderRegister();
    const dialog = await openDialog();
    await userEvent.type(
      within(dialog).getByLabelText('Choose a name'),
      'ALICE'
    );
    expect(
      await within(dialog).findByText(
        'ALICE looks too much like alice, which is already registered'
      )
    ).toBeInTheDocument();
    expect(
      within(dialog).getByRole('button', { name: 'Register name' })
    ).toBeDisabled();
  });

  it('registers a free name with Enter, without the trailing spaces', async () => {
    mockQortalRequest('REGISTER_NAME', (request) => ({
      signature: 'sig-register',
      name: request.name,
      creatorAddress: 'QTestAddress',
    }));
    const store = renderRegister();
    const dialog = await openDialog();
    const field = within(dialog).getByLabelText('Choose a name');
    await userEvent.type(field, 'newname  ');
    expect(
      await within(dialog).findByText('newname is available')
    ).toBeInTheDocument();
    await userEvent.type(field, '{Enter}');
    await waitFor(() =>
      expect(qortalCallsFor('REGISTER_NAME')).toEqual([
        { action: 'REGISTER_NAME', name: 'newname' },
      ])
    );
    await waitFor(() =>
      expect(
        store.get(pendingTxsAtom).REGISTER_NAME?.['sig-register']
      ).toMatchObject({ name: 'newname', status: 'PENDING' })
    );
  });

  it('offers the spelling Core would take', async () => {
    renderRegister();
    const dialog = await openDialog();
    const field = within(dialog).getByLabelText('Choose a name');
    await userEvent.type(field, 'two  spaces');
    await userEvent.click(
      within(dialog).getByRole('button', { name: 'Use “two spaces”' })
    );
    expect(field).toHaveValue('two spaces');
    expect(
      await within(dialog).findByText('two spaces is available')
    ).toBeInTheDocument();
  });

  it("doesn't take a balance that isn't known yet for an empty one", async () => {
    renderRegister({ balance: null });
    const dialog = await openDialog();
    expect(await within(dialog).findByText('1.25 QORT')).toBeInTheDocument();
    expect(within(dialog).getByText('…')).toBeInTheDocument();
    expect(within(dialog).queryByRole('alert')).toBeNull();
  });

  it('stops when the balance does not cover the fee', async () => {
    renderRegister({ balance: 1 });
    const dialog = await openDialog();
    expect(await within(dialog).findByRole('alert')).toHaveTextContent(
      "Your balance doesn't cover the fee"
    );
    await userEvent.type(
      within(dialog).getByLabelText('Choose a name'),
      'free'
    );
    expect(
      await within(dialog).findByText('free is available')
    ).toBeInTheDocument();
    expect(
      within(dialog).getByRole('button', { name: 'Register name' })
    ).toBeDisabled();
  });

  it('says why New name is off while the primary name is for sale', () => {
    renderRegister({ primary: 'alice', forSale: ['alice'] });
    expect(screen.getByRole('button', { name: 'New name' })).toBeDisabled();
    expect(
      screen.getByLabelText(
        'Your primary name is for sale. Cancel the sale to register a new name.'
      )
    ).toBeInTheDocument();
  });
});

describe('approving it in Hub', () => {
  beforeEach(() => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    mockFetchRoute('/transactions/search', []);
  });
  afterEach(() => vi.useRealTimers());

  /** Lets time pass in steps, so that React draws in between. */
  async function wait(ms: number, step = 5_000) {
    for (let left = ms; left > 0; left -= step)
      await act(async () => {
        await vi.advanceTimersByTimeAsync(Math.min(step, left));
      });
  }

  /** Registers "newname", which the person approves after `seconds`. */
  async function registerWithApprovalAfter(seconds: number) {
    mockQortalRequest(
      'REGISTER_NAME',
      (request) =>
        new Promise((resolve) =>
          setTimeout(
            () =>
              resolve({
                type: 'REGISTER_NAME',
                signature: 'sig-register',
                name: request.name,
                creatorAddress: 'QTestAddress',
                timestamp: Date.now(),
              }),
            seconds * 1000
          )
        )
    );
    const store = createStore();
    store.set(balanceAtom, { address: 'QTestAddress', value: 100 });
    render(
      <Provider store={store}>
        <PendingTxsProvider>
          <PendingTxsList />
          <RegisterName />
        </PendingTxsProvider>
      </Provider>
    );
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    await user.click(screen.getByRole('button', { name: 'New name' }));
    const dialog = screen.getByRole('dialog');
    await user.type(within(dialog).getByLabelText('Choose a name'), 'newname');
    await within(dialog).findByText('newname is available');
    await user.click(
      within(dialog).getByRole('button', { name: 'Register name' })
    );
    return store;
  }

  it('after 40 seconds: it waits for its block, and nothing went wrong', async () => {
    const store = await registerWithApprovalAfter(40);
    await wait(45_000);
    expect(showError).not.toHaveBeenCalled();
    expect(Object.keys(store.get(pendingTxsAtom).REGISTER_NAME ?? {})).toEqual([
      'sig-register',
    ]);
    expect(screen.getByText('Registering newname')).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('never answered: it says it may have gone through, and keeps looking', async () => {
    const store = await registerWithApprovalAfter(3600);
    await wait(5 * 60_000 + 1000, 20_000);
    expect(vi.mocked(showError).mock.calls.map((call) => call[0])).toEqual([
      "Qortal didn't answer in time, but it may still have gone through. Names keeps looking for it: wait for the result before you try again",
    ]);
    expect(
      screen.getByText('Registering newname · no answer yet, looking for it')
    ).toBeInTheDocument();

    // The node has it a little later.
    mockFetchRoute('/transactions/search', [
      {
        type: 'REGISTER_NAME',
        signature: 'sig-late',
        name: 'newname',
        creatorAddress: 'QTestAddress',
        timestamp: Date.now(),
      },
    ]);
    mockFetchRoute('/transactions/signature/', { signature: 'sig-late' });
    await wait(2 * 60_000, 20_000);
    expect(Object.keys(store.get(pendingTxsAtom).REGISTER_NAME ?? {})).toEqual([
      'sig-late',
    ]);
    expect(screen.getByText('Registering newname')).toBeInTheDocument();
  });

  it('never answered and never found: it stops looking after a quarter of an hour', async () => {
    const store = await registerWithApprovalAfter(3600);
    await wait(18 * 60_000, 20_000);
    expect(store.get(pendingTxsAtom)).toEqual({});
  });
});
