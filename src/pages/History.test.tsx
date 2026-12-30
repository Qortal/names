import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createStore, Provider } from 'jotai';
import { useGlobal } from 'qapp-core';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import '../i18n/i18n';
import { resetGiftCaches } from '../api/gifts';
import { HISTORY_PAGE } from '../api/history';
import { primaryNameOf, resetNamesApiCaches } from '../api/names';
import { HubThemeProvider } from '../hub-theme';
import { primaryNameAtom } from '../state/global/names';
import {
  GIVER,
  GIVER_KEY,
  giftPackage,
  mockSales,
  NOW,
  OTHER,
  TAKER,
  toBase64,
} from '../test/giftFixtures';
import { makeGlobalMock } from '../test/qappCoreMock';
import { mockFetchRoute, mockQortalRequest } from '../test/setup';
import { themeConfig, THEME_STORAGE_KEY } from '../theme/hubThemeConfig';
import History from './History';

vi.mock('qapp-core', () =>
  import('../test/qappCoreMock').then((m) => m.qappCoreModuleMock())
);

const HOUR = 3_600_000;

/** Giver's name transactions, as Core keeps them. */
const CHAIN = [
  {
    type: 'BUY_NAME',
    signature: 'bought-beta',
    timestamp: NOW + HOUR,
    creatorAddress: GIVER,
    seller: OTHER,
    name: 'beta',
    amount: '1.00000000',
  },
  // Taker's purchase of the gift: shown as the gift.
  {
    type: 'BUY_NAME',
    signature: 'bought-spare',
    timestamp: NOW + 60_000,
    creatorAddress: TAKER,
    seller: GIVER,
    name: 'spare',
    amount: '2.50000000',
  },
  {
    type: 'REGISTER_NAME',
    signature: 'registered-alpha',
    timestamp: NOW - 24 * HOUR,
    creatorAddress: GIVER,
    name: 'alpha',
  },
];

function signIn(address: string) {
  vi.mocked(useGlobal).mockReturnValue(
    makeGlobalMock({
      address,
      name: 'Giver',
      publicKey: GIVER_KEY,
    }) as unknown as ReturnType<typeof useGlobal>
  );
}

/**
 * The node: Giver's history, and one gift of "spare" to Taker that Taker
 * took and Giver paid back.
 */
function mockNode({
  chain = CHAIN,
  gift = true,
}: { chain?: object[]; gift?: boolean } = {}) {
  const pkg = giftPackage('spare', 2.5);
  mockFetchRoute('/arbitrary/resources/search', (url) =>
    gift && url.searchParams.get('service') === 'DOCUMENT_PRIVATE'
      ? [
          {
            name: 'Giver',
            identifier: pkg.packageIdentifier,
            size: 1300,
            created: NOW,
          },
        ]
      : []
  );
  mockQortalRequest('FETCH_QDN_RESOURCE', 'ZW5jcnlwdGVk');
  mockQortalRequest('DECRYPT_DATA', toBase64(pkg));
  mockSales(true);
  mockFetchRoute('/names', (url) => {
    const name = decodeURIComponent(url.pathname.slice('/names/'.length));
    if (name === 'Giver') return { name, owner: GIVER, isForSale: false };
    if (name === 'spare') return { name, owner: TAKER, isForSale: false };
    return { error: 401, message: 'name unknown' };
  });
  mockFetchRoute('/names/primary', (url) => {
    if (url.pathname.endsWith(TAKER)) return { name: 'Taker' };
    if (url.pathname.endsWith(OTHER)) return { name: 'Somebody' };
    return {};
  });
  mockFetchRoute('/transactions/unconfirmed', []);
  mockFetchRoute('/transactions/search', (url) => {
    const types = url.searchParams.getAll('txType');
    const address = url.searchParams.get('address');
    if (types.length === 1 && types[0] === 'PAYMENT') {
      return [
        {
          type: 'PAYMENT',
          signature: 'payback',
          timestamp: NOW + 120_000,
          blockHeight: 12,
          creatorAddress: GIVER,
          recipient: TAKER,
          amount: '2.50000000',
        },
      ];
    }
    const offset = Number(url.searchParams.get('offset') ?? 0);
    const limit = Number(url.searchParams.get('limit') ?? 50);
    return chain
      .filter(
        (tx) =>
          types.includes((tx as { type: string }).type) &&
          (address === GIVER ||
            (tx as { creatorAddress: string }).creatorAddress === address)
      )
      .slice(offset, offset + limit);
  });
}

function renderHistory() {
  const store = createStore();
  store.set(primaryNameAtom, 'Giver');
  render(
    <Provider store={store}>
      <HubThemeProvider storageKey={THEME_STORAGE_KEY} config={themeConfig}>
        <History />
      </HubThemeProvider>
    </Provider>
  );
}

const lines = () =>
  within(screen.getByRole('list', { name: 'Name history' }))
    .getAllByRole('listitem')
    // Each line's first sentence, without the avatar's letter.
    .map((item) => item.querySelector('p')?.textContent);

describe('Name history', () => {
  beforeEach(() => {
    resetGiftCaches();
    resetNamesApiCaches();
    signIn(GIVER);
  });

  it('lists names bought, registered and given, newest first', async () => {
    mockNode();
    renderHistory();
    expect(
      screen.getByRole('heading', { name: 'Name history' })
    ).toBeInTheDocument();
    expect(await screen.findByText('Bought beta from Somebody')).toBeVisible();
    expect(
      await screen.findByText('Offer of spare to Taker')
    ).toBeInTheDocument();
    expect(
      screen.getByText(/^.+ · Accepted: you sent the 2\.5 QORT back$/)
    ).toBeInTheDocument();
    expect(screen.getByText(/^.+ · 1 QORT$/)).toBeInTheDocument();
    const shown = lines();
    expect(shown).toHaveLength(3);
    expect(shown[0]).toMatch(/^Bought beta from Somebody/);
    expect(shown[1]).toMatch(/^Offer of spare to Taker/);
    expect(shown[2]).toMatch(/^Registered alpha/);
    // Taker's purchase of the gift shows only as the gift.
    expect(screen.queryByText(/^Sold spare/)).toBeNull();
  });

  it("doesn't say a name came from itself, or went to itself", async () => {
    // Somebody is known only by the name they sold, and Taker by the gift.
    mockNode();
    mockFetchRoute('/names/primary', (url) => ({
      name: url.pathname.endsWith(TAKER) ? 'spare' : 'beta',
    }));
    renderHistory();
    await waitFor(() => expect(lines()).toHaveLength(3));
    // Their names have been read, so they could show.
    await act(async () => {
      await Promise.all([OTHER, TAKER].map(primaryNameOf));
    });
    expect(lines()).toEqual([
      'Bought beta from QSomeon…xxxxxx',
      'Offer of spare to Taker',
      expect.stringMatching(/^Registered alpha/),
    ]);
  });

  it('filters gifts, purchases and sales, and registrations', async () => {
    mockNode();
    renderHistory();
    await screen.findByText('Offer of spare to Taker');

    await userEvent.click(screen.getByRole('button', { name: 'Gifts' }));
    expect(screen.getByRole('button', { name: 'Gifts' })).toHaveAttribute(
      'aria-pressed',
      'true'
    );
    await waitFor(() => expect(lines()).toHaveLength(1));
    expect(lines()[0]).toMatch(/^Offer of spare to Taker/);

    await userEvent.click(
      screen.getByRole('button', { name: 'Bought and sold' })
    );
    await waitFor(() =>
      expect(lines()).toEqual([expect.stringMatching(/^Bought beta/)])
    );

    await userEvent.click(
      screen.getByRole('button', { name: 'Registered and renamed' })
    );
    await waitFor(() =>
      expect(lines()).toEqual([expect.stringMatching(/^Registered alpha/)])
    );
  });

  it('reads older transactions on request', async () => {
    mockNode({
      gift: false,
      chain: Array.from({ length: HISTORY_PAGE + 1 }, (_, i) => ({
        type: 'REGISTER_NAME',
        signature: `s${i}`,
        timestamp: NOW - i * HOUR,
        creatorAddress: GIVER,
        name: `name${i}`,
      })),
    });
    renderHistory();
    await screen.findByText('Registered name0');
    expect(lines()).toHaveLength(HISTORY_PAGE);
    await userEvent.click(screen.getByRole('button', { name: 'Show more' }));
    await screen.findByText(`Registered name${HISTORY_PAGE}`);
    expect(lines()).toHaveLength(HISTORY_PAGE + 1);
    expect(screen.queryByRole('button', { name: 'Show more' })).toBeNull();
  });

  it('says so when there is nothing yet', async () => {
    mockNode({ chain: [], gift: false });
    renderHistory();
    expect(await screen.findByText('Nothing here yet')).toBeInTheDocument();
    expect(
      screen.getByText(
        'Names you register, rename, sell, buy or give show here'
      )
    ).toBeInTheDocument();
  });

  it('can try again when the node fails', async () => {
    mockNode({ gift: false });
    let fail = true;
    mockFetchRoute('/transactions/search', (url) =>
      fail
        ? new Response('busy', { status: 503 })
        : CHAIN.filter((tx) =>
            url.searchParams.getAll('txType').includes(tx.type)
          ).filter((tx) => tx.signature !== 'bought-spare')
    );
    renderHistory();
    expect(
      await screen.findByText("Your node couldn't read the history")
    ).toBeInTheDocument();
    fail = false;
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('Registered alpha')).toBeInTheDocument();
    expect(
      screen.queryByText("Your node couldn't read the history")
    ).toBeNull();
  });

  it('says so when the gifts could not be read, and reads them again', async () => {
    mockNode({ chain: [] });
    let fail = true;
    const pkg = giftPackage('spare', 2.5);
    mockFetchRoute('/arbitrary/resources/search', (url) => {
      if (url.searchParams.get('service') !== 'DOCUMENT_PRIVATE') return [];
      if (fail) return new Response('busy', { status: 503 });
      return [
        {
          name: 'Giver',
          identifier: pkg.packageIdentifier,
          size: 1300,
          created: NOW,
        },
      ];
    });
    renderHistory();
    expect(
      await screen.findByText("Your node couldn't read the history")
    ).toBeInTheDocument();
    expect(screen.queryByText('Nothing here yet')).toBeNull();
    fail = false;
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(
      await screen.findByText('Offer of spare to Taker')
    ).toBeInTheDocument();
    expect(
      screen.queryByText("Your node couldn't read the history")
    ).toBeNull();
  });

  it('asks to sign in without an account', () => {
    vi.mocked(useGlobal).mockReturnValue(
      makeGlobalMock({ address: '' }) as unknown as ReturnType<typeof useGlobal>
    );
    mockNode();
    renderHistory();
    expect(screen.queryByRole('group')).toBeNull();
    expect(screen.queryByRole('list')).toBeNull();
  });
});
