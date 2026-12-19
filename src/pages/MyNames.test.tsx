import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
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

// What the list was last told scrolls it.
const list = vi.hoisted(() => ({
  scrollParent: undefined as HTMLElement | undefined,
}));

vi.mock('react-virtuoso', () => ({
  Virtuoso: <T,>({
    data,
    itemContent,
    customScrollParent,
  }: {
    data: T[];
    itemContent: (index: number, item: T) => ReactNode;
    customScrollParent?: HTMLElement;
  }) => {
    list.scrollParent = customScrollParent;
    return (
      <div data-testid="rows">
        {data.map((item, i) => (
          <div key={i}>{itemContent(i, item)}</div>
        ))}
      </div>
    );
  },
}));

/** The page's scroller, as the app's main area: scrolled by hand. */
function scrollablePage(room = 1600) {
  const page = screen.getByRole('main');
  let top = 0;
  Object.defineProperty(page, 'clientHeight', { value: 400 });
  Object.defineProperty(page, 'scrollHeight', { value: 400 + room });
  Object.defineProperty(page, 'scrollTop', {
    get: () => top,
    set: (value: number) => {
      top = value;
    },
  });
  return {
    page,
    top: () => top,
    scrollTo: (value: number) => {
      top = value;
      fireEvent.scroll(page);
    },
  };
}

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
                  <Route
                    path="/"
                    element={
                      <main style={{ overflowY: 'auto' }}>
                        <MyNames />
                      </main>
                    }
                  />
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

/** The names under the primary one, in the order shown. */
const rowNames = () =>
  within(screen.getByTestId('rows'))
    .getAllByText(/.+/, { selector: 'p' })
    .map((el) => el.textContent);

const follows = (first: Element, second: Element) =>
  Boolean(
    first.compareDocumentPosition(second) & Node.DOCUMENT_POSITION_FOLLOWING
  );

beforeEach(() => {
  resetNamesApiCaches();
  resetGiftCaches();
  vi.mocked(useGlobal).mockReturnValue(
    makeGlobalMock() as unknown as ReturnType<typeof useGlobal>
  );
  mockFetchRoute('/arbitrary/resources/searchsimple', []);
  mockFetchRoute('/arbitrary/resources/search', []);
  mockFetchRoute('/transactions/unitfee', '125000000');
});

describe('My names', () => {
  it('pins the primary name above the search and the sort', () => {
    renderPage(['bob', 'alice', 'carol'], { primary: 'alice' });
    expect(screen.getByText('alice · Names owned: 3')).toBeInTheDocument();
    const primary = screen.getByText('Primary');
    const search = screen.getByRole('searchbox', { name: 'Search your names' });
    const sort = screen.getByRole('combobox', { name: 'Sort by' });
    expect(follows(primary, search)).toBe(true);
    expect(follows(search, sort)).toBe(true);
    expect(follows(sort, screen.getByTestId('rows'))).toBe(true);
    // Not in the header any more: the only search is this one.
    expect(document.querySelector('[data-page-search]')).toBeNull();
    expect(rowNames()).toEqual(['bob', 'carol']);
  });

  it('has New name on the account card, after Settings', () => {
    renderPage(['bob', 'alice', 'carol'], { primary: 'alice' });
    const card = screen.getByRole('region', { name: 'Account overview' });
    const newName = within(card).getByRole('button', { name: 'New name' });
    expect(
      follows(within(card).getByRole('link', { name: 'Settings' }), newName)
    ).toBe(true);
    expect(screen.getAllByRole('button', { name: 'New name' })).toHaveLength(1);
  });

  it('searches the names under the primary one, which stays', async () => {
    renderPage(['amber', 'bob', 'cedar', 'dune', 'ember', 'fern'], {
      primary: 'bob',
    });
    await userEvent.type(
      screen.getByRole('searchbox', { name: 'Search your names' }),
      'er'
    );
    await waitFor(() => expect(rowNames()).toEqual(['amber', 'ember', 'fern']));
    // Still on top, above the search.
    const search = screen.getByRole('searchbox', { name: 'Search your names' });
    expect(
      screen
        .getAllByText('bob', { selector: 'p' })
        .some((title) => follows(title, search))
    ).toBe(true);
  });

  it('says when no other name matches the search', async () => {
    renderPage(['amber', 'bob', 'ember'], { primary: 'bob' });
    await userEvent.type(
      screen.getByRole('searchbox', { name: 'Search your names' }),
      'zz'
    );
    expect(await screen.findByText(/No names match/i)).toBeInTheDocument();
    expect(screen.getByText('Primary')).toBeInTheDocument();
  });

  it('sorts the names under the primary one', async () => {
    renderPage(['delta', 'alpha', 'charlie', 'Bravo'], { primary: 'delta' });
    // Core's order, oldest registration first.
    expect(rowNames()).toEqual(['alpha', 'charlie', 'Bravo']);
    const sort = screen.getByRole('combobox', { name: 'Sort by' });
    expect(sort).toHaveTextContent('Registered: oldest first');

    await userEvent.click(sort);
    await userEvent.click(screen.getByRole('option', { name: 'Name: A to Z' }));
    expect(rowNames()).toEqual(['alpha', 'Bravo', 'charlie']);

    await userEvent.click(sort);
    await userEvent.click(
      screen.getByRole('option', { name: 'Registered: newest first' })
    );
    expect(rowNames()).toEqual(['Bravo', 'charlie', 'alpha']);
    expect(follows(screen.getByText('Primary'), sort)).toBe(true);
  });

  it('goes back to the top of the list for a new order', async () => {
    renderPage(['delta', 'alpha', 'charlie', 'Bravo'], { primary: 'delta' });
    const { scrollTo, top } = scrollablePage();
    scrollTo(500);
    const start = screen.getByTestId('rows').parentElement as HTMLElement;
    const head = start.previousElementSibling as HTMLElement;
    const at = (el: HTMLElement, top: number, bottom: number) =>
      vi
        .spyOn(el, 'getBoundingClientRect')
        .mockReturnValue({ top, bottom } as DOMRect);
    // The head sticks at the top; the first names went 300 px up under it.
    at(head, 60, 180);
    at(start, -120, 900);
    const sortBy = async (option: string) => {
      await userEvent.click(screen.getByRole('combobox', { name: 'Sort by' }));
      await userEvent.click(screen.getByRole('option', { name: option }));
    };
    await sortBy('Name: A to Z');
    expect(top()).toBe(200);
    // With the first name in view already, the page stays where it is.
    at(start, 180, 1200);
    await sortBy('Name: Z to A');
    expect(top()).toBe(200);
  });

  it('puts the names with an avatar first', async () => {
    // One search for every name; only these two have an avatar.
    mockFetchRoute('/arbitrary/resources/search', () =>
      ['charlie', 'Bravo'].map((name) => ({
        name,
        service: 'THUMBNAIL',
        identifier: 'qortal_avatar',
      }))
    );
    renderPage(['delta', 'alpha', 'charlie', 'Bravo'], { primary: 'delta' });
    await userEvent.click(screen.getByRole('combobox', { name: 'Sort by' }));
    await userEvent.click(
      screen.getByRole('option', { name: 'With avatar first' })
    );
    await waitFor(() =>
      expect(rowNames()).toEqual(['charlie', 'Bravo', 'alpha'])
    );
  });

  it('scrolls the names with the page, from anywhere on it', () => {
    renderPage(['alice', 'bob', 'carol'], { primary: 'alice' });
    expect(list.scrollParent).toBe(screen.getByRole('main'));
  });

  it('leaves the next page at the top', () => {
    renderPage(['alice', 'bob', 'carol'], { primary: 'alice' });
    const { scrollTo, top } = scrollablePage();
    scrollTo(500);
    cleanup();
    expect(top()).toBe(0);
  });

  it('folds the account card while the page is scrolled down', () => {
    renderPage(
      Array.from({ length: 30 }, (_, i) => `name${i}`),
      { primary: 'name0' }
    );
    const card = screen.getByRole('region', { name: 'Account overview' });
    const { scrollTo } = scrollablePage();
    // The primary name's row folds into the slim bar with it.
    const primaryRow = () => screen.getByText('Primary').closest('[inert]');
    expect(card).not.toHaveAttribute('data-compact');
    expect(primaryRow()).toBeNull();
    scrollTo(200);
    expect(card).toHaveAttribute('data-compact');
    expect(primaryRow()).not.toBeNull();
    scrollTo(0);
    expect(card).not.toHaveAttribute('data-compact');
    expect(primaryRow()).toBeNull();
  });

  it('has no search row while there is nothing to search or sort', () => {
    renderPage(['alice', 'bob'], { primary: 'alice' });
    expect(screen.queryByRole('searchbox')).toBeNull();
    expect(screen.queryByRole('combobox', { name: 'Sort by' })).toBeNull();
    // New name stays on the account card.
    expect(
      within(
        screen.getByRole('region', { name: 'Account overview' })
      ).getByRole('button', { name: 'New name' })
    ).toBeInTheDocument();
    expect(rowNames()).toEqual(['bob']);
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

  it('keeps a settled gift off the page, for the name history', async () => {
    mockGift('Giver', GIVER);
    // Taker holds the name now: the gift is settled.
    mockFetchRoute('/names', (url) => {
      const name = decodeURIComponent(url.pathname.slice('/names/'.length));
      if (name === 'Giver') return { name, owner: GIVER };
      if (name === 'spare') return { name, owner: TAKER, isForSale: false };
      return { error: 401, message: 'name unknown' };
    });
    renderPage(['Taker', 'spare'], { primary: 'Taker' });
    expect(
      await screen.findByRole('link', { name: 'Name history' })
    ).toHaveAttribute('href', '/history');
    expect(screen.queryByRole('region', { name: 'Name gifts' })).toBeNull();
  });

  it('offers the name history to an account that sold or bought a name', async () => {
    vi.mocked(useGlobal).mockReturnValue(
      makeGlobalMock({
        address: TAKER,
        name: 'Taker',
      }) as unknown as ReturnType<typeof useGlobal>
    );
    mockFetchRoute('/arbitrary/resources/searchsimple', []);
    mockFetchRoute('/transactions/search', (url) =>
      url.searchParams.get('txType') === 'BUY_NAME'
        ? [{ type: 'BUY_NAME', signature: 'b', name: 'spare' }]
        : []
    );
    renderPage(['Taker'], { primary: 'Taker' });
    expect(
      await screen.findByRole('link', { name: 'Name history' })
    ).toBeInTheDocument();
  });

  it('has no name history for an account with none', async () => {
    vi.mocked(useGlobal).mockReturnValue(
      makeGlobalMock({
        address: TAKER,
        name: 'Taker',
      }) as unknown as ReturnType<typeof useGlobal>
    );
    mockFetchRoute('/arbitrary/resources/searchsimple', []);
    mockFetchRoute('/transactions/search', []);
    renderPage(['Taker'], { primary: 'Taker' });
    await screen.findByRole('link', { name: 'Settings' });
    // Give the page a moment to show the link, if it wrongly would.
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(screen.queryByRole('link', { name: 'Name history' })).toBeNull();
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
