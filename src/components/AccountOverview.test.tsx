import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createStore, Provider } from 'jotai';
import { useGlobal } from 'qapp-core';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import '../i18n/i18n';
import { resetNamesApiCaches } from '../api/names';
import {
  forSaleAtom,
  namesAtom,
  namesStatusAtom,
  pendingTxsAtom,
  PendingTxsState,
  primaryNameAtom,
} from '../state/global/names';
import { makeGlobalMock } from '../test/qappCoreMock';
import { mockFetchRoute } from '../test/setup';
import { AccountOverview } from './AccountOverview';

vi.mock('qapp-core', () =>
  import('../test/qappCoreMock').then((m) => m.qappCoreModuleMock())
);

const ADDRESS = 'QXiHHZprervqeo5wv7cf1cHnD4MUU1onrq';

const FEES: Record<string, string> = {
  REGISTER_NAME: '125000000',
  UPDATE_NAME: '1000000',
  SELL_NAME: '1000000',
  CANCEL_SELL_NAME: '1000000',
  BUY_NAME: '1000000',
  ARBITRARY: '1000000',
};

function setPhone(phone: boolean) {
  window.matchMedia = ((query: string) => ({
    matches: phone && query.includes('max-width:599'),
    media: query,
    onchange: null,
    addListener() {},
    removeListener() {},
    addEventListener() {},
    removeEventListener() {},
    dispatchEvent: () => false,
  })) as unknown as typeof window.matchMedia;
}

function renderOverview() {
  const store = createStore();
  store.set(primaryNameAtom, 'alice');
  store.set(
    namesAtom,
    ['alice', 'bob', 'carol', 'dave', 'erin', 'fay', 'gus'].map((name) => ({
      name,
      owner: ADDRESS,
    }))
  );
  store.set(namesStatusAtom, 'ready');
  store.set(forSaleAtom, [
    { name: 'bob', salePrice: 5 },
    { name: 'carol', salePrice: 7 },
    { name: 'dave', salePrice: 9 },
    { name: 'erin', salePrice: 2 },
    { name: 'someone-else', salePrice: 1 },
  ]);
  store.set(pendingTxsAtom, {
    SELL_NAME: {
      sig: {
        type: 'SELL_NAME',
        name: 'fay',
        signature: 'sig',
        timestamp: 1,
        status: 'PENDING',
        callback: () => {},
      },
    },
  } as unknown as PendingTxsState);
  render(
    <Provider store={store}>
      <AccountOverview />
    </Provider>
  );
}

beforeEach(() => {
  resetNamesApiCaches();
  setPhone(false);
  vi.mocked(useGlobal).mockReturnValue(
    makeGlobalMock({ address: ADDRESS }) as unknown as ReturnType<
      typeof useGlobal
    >
  );
  mockFetchRoute('/transactions/unitfee', (url) => {
    const fee = FEES[url.searchParams.get('txType') ?? ''];
    return fee ?? new Response('', { status: 400 });
  });
});

describe('Account overview', () => {
  it('sums up the account', () => {
    renderOverview();
    const card = screen.getByRole('region', { name: 'Account overview' });
    expect(within(card).getByText('alice')).toBeInTheDocument();
    expect(within(card).getByText('Primary')).toBeInTheDocument();
    expect(within(card).getByText('QXiHHZp…U1onrq')).toBeInTheDocument();
    expect(within(card).getByText('Your balance')).toBeInTheDocument();
    expect(within(card).getByText('100')).toBeInTheDocument();
    expect(within(card).getByText('7')).toBeInTheDocument();
    // Only the account's own names count, three are listed, then the rest.
    expect(within(card).getByText('4')).toBeInTheDocument();
    expect(
      within(card).getByText('bob · carol · dave +1 more')
    ).toBeInTheDocument();
    expect(within(card).getByText('1')).toBeInTheDocument();
    expect(within(card).getByText('fay')).toBeInTheDocument();
  });

  it('lists what each action costs', async () => {
    renderOverview();
    const costs = screen.getByRole('button', {
      name: 'What each action costs',
    });
    expect(costs).toHaveAttribute('aria-expanded', 'true');
    expect(
      await screen.findByText(`${(1.25).toLocaleString()} QORT`)
    ).toBeInTheDocument();
    expect(screen.getByText('Register a name')).toBeInTheDocument();
    expect(screen.getByText('Set an avatar')).toBeInTheDocument();
    expect(
      await screen.findByText(`Price + ${(0.01).toLocaleString()} QORT`)
    ).toBeInTheDocument();
  });

  it('folds the costs on a phone until opened', async () => {
    setPhone(true);
    renderOverview();
    const costs = screen.getByRole('button', {
      name: 'What each action costs',
    });
    expect(costs).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByText('Register a name')).not.toBeVisible();
    await userEvent.click(costs);
    expect(costs).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByText('Register a name')).toBeVisible();
  });

  it('copies the address', async () => {
    const writeText = vi.fn(() => Promise.resolve());
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText },
      configurable: true,
    });
    renderOverview();
    await userEvent.click(screen.getByRole('button', { name: 'Copy address' }));
    expect(writeText).toHaveBeenCalledWith(ADDRESS);
  });

  it('shows nothing without an account', () => {
    vi.mocked(useGlobal).mockReturnValue(
      makeGlobalMock({ address: '' }) as unknown as ReturnType<typeof useGlobal>
    );
    renderOverview();
    expect(screen.queryByRole('region')).toBeNull();
  });
});
