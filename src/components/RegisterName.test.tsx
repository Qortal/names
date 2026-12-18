import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createStore, Provider } from 'jotai';
import { useQortBalance } from 'qapp-core';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import '../i18n/i18n';
import { resetNamesApiCaches } from '../api/names';
import {
  forSaleAtom,
  pendingTxsAtom,
  primaryNameAtom,
} from '../state/global/names';
import {
  mockFetchRoute,
  mockQortalRequest,
  qortalCallsFor,
} from '../test/setup';
import RegisterName from './RegisterName';

vi.mock('qapp-core', () =>
  import('../test/qappCoreMock').then((m) => m.qappCoreModuleMock())
);

type Balance = ReturnType<typeof useQortBalance>;

function setBalance(value: number) {
  vi.mocked(useQortBalance).mockReturnValue({
    value,
    isLoading: false,
  } as unknown as Balance);
}

function renderRegister(
  options: { primary?: string; forSale?: string[] } = {}
) {
  const store = createStore();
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
  setBalance(100);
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

  it('stops when the balance does not cover the fee', async () => {
    setBalance(1);
    renderRegister();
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
