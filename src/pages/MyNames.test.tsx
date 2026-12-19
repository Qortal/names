import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createStore, Provider } from 'jotai';
import type { ReactNode } from 'react';
import { MemoryRouter, Outlet, Route, Routes } from 'react-router-dom';
import { useGlobal } from 'qapp-core';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import '../i18n/i18n';
import { resetGiftCaches } from '../api/gifts';
import { resetNamesApiCaches } from '../api/names';
import { HubThemeProvider } from '../hub-theme';
import { themeConfig, THEME_STORAGE_KEY } from '../theme/hubThemeConfig';
import { FetchNamesProvider } from '../state/contexts/FetchNamesProvider';
import { PendingTxsProvider } from '../state/contexts/PendingTxsProvider';
import {
  ListStatus,
  namesAtom,
  namesStatusAtom,
  primaryNameAtom,
} from '../state/global/names';
import {
  giftPackage,
  GIVER,
  OTHER,
  TAKER,
  TAKER_KEY,
  toBase64,
} from '../test/giftFixtures';
import { makeGlobalMock } from '../test/qappCoreMock';
import {
  mockFetchRoute,
  mockQortalRequest,
  qortalCallsFor,
} from '../test/setup';
import type { NameDataActions } from '../hooks/useNameData';
import { MyNames } from './MyNames';

vi.mock('qapp-core', () =>
  import('../test/qappCoreMock').then((m) => m.qappCoreModuleMock())
);

vi.mock('react-virtuoso', () => ({
  Virtuoso: <T,>({
    data,
    itemContent,
  }: {
    data: T[];
    itemContent: (index: number, item: T) => ReactNode;
  }) => (
    <div data-testid="rows">
      {data.map((item, i) => (
        <div key={i}>{itemContent(i, item)}</div>
      ))}
    </div>
  ),
}));

function renderPage(
  names: string[],
  options: { primary?: string; status?: ListStatus } = {}
) {
  const store = createStore();
  store.set(
    namesAtom,
    names.map((name) => ({ name, owner: 'QTestAddress' }))
  );
  store.set(primaryNameAtom, options.primary ?? '');
  store.set(namesStatusAtom, options.status ?? 'ready');
  const actions: NameDataActions = {
    reloadMyNames: vi.fn(() => Promise.resolve()),
    reloadNamesForSale: vi.fn(() => Promise.resolve()),
  };
  render(
    <Provider store={store}>
      <HubThemeProvider storageKey={THEME_STORAGE_KEY} config={themeConfig}>
        <FetchNamesProvider>
          <PendingTxsProvider>
            <MemoryRouter>
              <Routes>
                <Route element={<Outlet context={actions} />}>
                  <Route path="/" element={<MyNames />} />
                </Route>
              </Routes>
            </MemoryRouter>
          </PendingTxsProvider>
        </FetchNamesProvider>
      </HubThemeProvider>
    </Provider>
  );
  return actions;
}

const rowNames = () =>
  within(screen.getByTestId('rows'))
    .getAllByText(/.+/, { selector: 'p' })
    .map((el) => el.textContent);

beforeEach(() => {
  resetNamesApiCaches();
  resetGiftCaches();
  vi.mocked(useGlobal).mockReturnValue(
    makeGlobalMock() as unknown as ReturnType<typeof useGlobal>
  );
  mockFetchRoute('/arbitrary/resources/searchsimple', []);
  mockFetchRoute('/transactions/unitfee', '125000000');
});

describe('My names', () => {
  it('lists the primary name first and sums up the account', () => {
    renderPage(['bob', 'alice', 'carol'], { primary: 'alice' });
    expect(screen.getByText('alice · Names owned: 3')).toBeInTheDocument();
    expect(rowNames()).toEqual(['alice', 'bob', 'carol']);
  });

  it('has a search over the names, however few', async () => {
    renderPage(['amber', 'bob', 'ember']);
    const search = screen.getByRole('searchbox', { name: 'Search your names' });
    // In the header's search slot, where every page has its search.
    expect(search.closest('[data-page-search]')).not.toBeNull();
    await userEvent.type(search, 'er');
    await waitFor(() => expect(rowNames()).toEqual(['amber', 'ember']));
  });

  it('filters a longer list', async () => {
    renderPage(['amber', 'bob', 'cedar', 'dune', 'ember', 'fern']);
    await userEvent.type(
      screen.getByRole('searchbox', { name: 'Search your names' }),
      'er'
    );
    await waitFor(() => expect(rowNames()).toEqual(['amber', 'ember', 'fern']));
  });

  it('retries a failed load', async () => {
    const actions = renderPage([], { status: 'error' });
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(actions.reloadMyNames).toHaveBeenCalledOnce();
  });
});

describe('Name gifts on My names', () => {
  /** QDN holds one package for the account, published under `publisher`. */
  function mockGift(publisher: string, publisherOwner: string) {
    vi.mocked(useGlobal).mockReturnValue(
      makeGlobalMock({
        address: TAKER,
        name: 'Taker',
        publicKey: TAKER_KEY,
      }) as unknown as ReturnType<typeof useGlobal>
    );
    const pkg = giftPackage('spare', 2.5, { createdAt: Date.now() });
    mockFetchRoute('/arbitrary/resources/searchsimple', (url) =>
      url.searchParams.get('service') === 'DOCUMENT_PRIVATE'
        ? [
            {
              name: publisher,
              identifier: pkg.packageIdentifier,
              size: 1300,
              created: pkg.createdAt,
            },
          ]
        : []
    );
    mockFetchRoute('/names', (url) => {
      const name = decodeURIComponent(url.pathname.slice('/names/'.length));
      if (name === publisher) return { name, owner: publisherOwner };
      if (name === 'spare') return { name, owner: GIVER, isForSale: false };
      return { error: 401, message: 'name unknown' };
    });
    mockFetchRoute('/names/primary', (url) =>
      url.pathname.endsWith(GIVER) ? { name: 'Giver' } : {}
    );
    mockQortalRequest('FETCH_QDN_RESOURCE', 'ZW5jcnlwdGVk');
    mockQortalRequest('DECRYPT_DATA', toBase64(pkg));
    return pkg;
  }

  it('shows a name offered to the account, read from its package on QDN', async () => {
    const pkg = mockGift('Giver', GIVER);
    renderPage(['Taker'], { primary: 'Taker' });
    const card = await screen.findByRole('region', { name: 'Name gifts' });
    expect(
      await within(card).findByText('spare · from Giver')
    ).toBeInTheDocument();
    expect(
      within(card).getByRole('button', { name: 'Accept: spare' })
    ).toBeEnabled();
    expect(qortalCallsFor('FETCH_QDN_RESOURCE')).toEqual([
      {
        action: 'FETCH_QDN_RESOURCE',
        name: 'Giver',
        service: 'DOCUMENT_PRIVATE',
        identifier: pkg.packageIdentifier,
        encoding: 'base64',
      },
    ]);
  });

  it("ignores a package published under a name that isn't the giver's", async () => {
    mockGift('Impostor', OTHER);
    renderPage(['Taker'], { primary: 'Taker' });
    await waitFor(() => expect(qortalCallsFor('DECRYPT_DATA')).toHaveLength(1));
    // Give the page a moment to show the card, if it wrongly would.
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(screen.queryByRole('region', { name: 'Name gifts' })).toBeNull();
  });
});
