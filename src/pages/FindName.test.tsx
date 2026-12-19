import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createStore, Provider } from 'jotai';
import type { ReactNode } from 'react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import '../i18n/i18n';
import { resetNamesApiCaches } from '../api/names';
import { HubThemeProvider } from '../hub-theme';
import { themeConfig, THEME_STORAGE_KEY } from '../theme/hubThemeConfig';
import {
  fetchCallsFor,
  mockFetchRoute,
  mockQortalRequest,
  qortalCallsFor,
} from '../test/setup';
import { countByService } from '../utils/published';
import { FindName } from './FindName';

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
    <div>
      {data.map((item, i) => (
        <div key={i}>{itemContent(i, item)}</div>
      ))}
    </div>
  ),
}));

const NAMES = [
  { name: 'alice', owner: 'QTestAddress', registered: Date.UTC(2024, 0, 2) },
  {
    name: 'bob',
    owner: 'QBobOwnerAddressXXXXXXXXXXXXXXXXXX',
    registered: Date.UTC(2023, 4, 6),
    isForSale: true,
    salePrice: 12,
  },
];

function MarketProbe() {
  const location = useLocation();
  return <p>market {location.search}</p>;
}

function renderPage() {
  render(
    <Provider store={createStore()}>
      <HubThemeProvider storageKey={THEME_STORAGE_KEY} config={themeConfig}>
        <MemoryRouter initialEntries={['/find']}>
          <Routes>
            <Route path="/find" element={<FindName />} />
            <Route path="/market" element={<MarketProbe />} />
          </Routes>
        </MemoryRouter>
      </HubThemeProvider>
    </Provider>
  );
}

beforeEach(() => {
  resetNamesApiCaches();
  mockFetchRoute('/names', NAMES);
  mockFetchRoute('/names/search', (url) =>
    NAMES.filter((n) => n.name.includes(url.searchParams.get('query') ?? ''))
  );
  mockFetchRoute('/arbitrary/resources/searchsimple', (url) =>
    url.searchParams.get('service') === 'THUMBNAIL'
      ? []
      : [
          {
            name: 'bob',
            service: 'WEBSITE',
            identifier: 'default',
            created: 1,
          },
          { name: 'bob', service: 'DOCUMENT', identifier: 'notes', created: 2 },
          { name: 'bob', service: 'DOCUMENT', identifier: 'more', created: 3 },
          {
            name: 'bob',
            service: 'MAIL_PRIVATE',
            identifier: 'secret',
            created: 4,
          },
        ]
  );
});

describe('Find a name', () => {
  it('lists every name with its owner and date', async () => {
    renderPage();
    expect(
      await screen.findByRole('button', { name: 'alice' })
    ).toBeInTheDocument();
    expect(screen.getByText('Yours')).toBeInTheDocument();
    expect(screen.getByText(/For sale · 12 QORT/)).toBeInTheDocument();
    // The whole address: a shortened one can't be told from a look-alike.
    expect(
      screen.getByText('QBobOwnerAddressXXXXXXXXXXXXXXXXXX')
    ).toBeInTheDocument();
    expect(screen.getByText('registered May 6, 2023')).toBeInTheDocument();
  });

  it("opens each name in Q-Mintership's explorer", async () => {
    mockQortalRequest('OPEN_NEW_TAB', true);
    renderPage();
    await userEvent.click(
      await screen.findByRole('button', {
        name: "Open bob in Q-Mintership's explorer",
      })
    );
    expect(qortalCallsFor('OPEN_NEW_TAB')).toEqual([
      {
        action: 'OPEN_NEW_TAB',
        qortalLink: 'qortal://APP/Q-Mintership/explorer/account/bob',
      },
    ]);
    // It opens the explorer, not the name's preview.
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('searches Core when a query is typed', async () => {
    renderPage();
    await screen.findByRole('button', { name: 'alice' });
    const search = screen.getByRole('searchbox', { name: 'Search all names' });
    expect(search.closest('[data-page-search]')).not.toBeNull();
    await userEvent.type(search, 'bo');
    await waitFor(() =>
      expect(screen.queryByRole('button', { name: 'alice' })).toBeNull()
    );
    expect(fetchCallsFor('/names/search')).toEqual([
      '/names/search?query=bo&prefix=false&limit=50&offset=0',
    ]);
  });

  it('says when nothing matches', async () => {
    renderPage();
    await screen.findByRole('button', { name: 'alice' });
    await userEvent.type(screen.getByRole('searchbox'), 'zzz');
    expect(
      await screen.findByText('No names contain “zzz”')
    ).toBeInTheDocument();
  });

  it('previews a name with what it published', async () => {
    mockQortalRequest('OPEN_NEW_TAB', true);
    renderPage();
    await userEvent.click(await screen.findByRole('button', { name: 'bob' }));
    const dialog = screen.getByRole('dialog', { name: 'bob' });
    expect(within(dialog).getByText('Owner')).toBeInTheDocument();
    expect(
      within(dialog).getByText('QBobOwnerAddressXXXXXXXXXXXXXXXXXX')
    ).toBeInTheDocument();
    expect(within(dialog).getByText('12 QORT')).toBeInTheDocument();
    expect(await within(dialog).findByText('DOCUMENT · 2')).toBeInTheDocument();
    expect(within(dialog).getByText('MAIL_PRIVATE · 1')).toBeInTheDocument();
    // Private identifiers are counted, not listed.
    expect(within(dialog).queryByText('secret')).toBeNull();
    expect(fetchCallsFor('/arbitrary/resources/searchsimple?name=bob')).toEqual(
      ['/arbitrary/resources/searchsimple?name=bob&limit=100&reverse=true']
    );
    await userEvent.click(
      within(dialog).getByRole('button', { name: 'Open website' })
    );
    expect(qortalCallsFor('OPEN_NEW_TAB')).toEqual([
      { action: 'OPEN_NEW_TAB', qortalLink: 'qortal://WEBSITE/bob' },
    ]);
    await userEvent.click(
      within(dialog).getByRole('button', {
        name: "Open in Q-Mintership's explorer",
      })
    );
    expect(qortalCallsFor('OPEN_NEW_TAB')[1]).toEqual({
      action: 'OPEN_NEW_TAB',
      qortalLink: 'qortal://APP/Q-Mintership/explorer/account/bob',
    });
  });

  it('links a name for sale to the market', async () => {
    renderPage();
    await userEvent.click(await screen.findByRole('button', { name: 'bob' }));
    await userEvent.click(
      screen.getByRole('button', { name: 'See it in Names for sale' })
    );
    expect(await screen.findByText('market ?name=bob')).toBeInTheDocument();
  });

  it('strikes a name that hides characters, as Qortal Hub does', async () => {
    const fake = `bob${String.fromCodePoint(0x2800)}`;
    mockFetchRoute('/names', [
      ...NAMES,
      {
        name: fake,
        owner: 'QImpostorAddressXXXXXXXXXXXXXXXXX',
        registered: Date.UTC(2025, 0, 1),
      },
    ]);
    renderPage();
    const impostor = await screen.findByRole('button', {
      name: `${fake}, name has hidden characters`,
    });
    expect(impostor.querySelector('[data-hidden-characters]')).not.toBeNull();
    expect(
      screen
        .getByRole('button', { name: 'bob' })
        .querySelector('[data-hidden-characters]')
    ).toBeNull();
  });
});

describe('countByService', () => {
  it('counts each service, the most used first', () => {
    expect(
      countByService([
        { service: 'APP' },
        { service: 'DOCUMENT' },
        { service: 'DOCUMENT' },
        { service: 'BLOG' },
      ])
    ).toEqual([
      ['DOCUMENT', 2],
      ['APP', 1],
      ['BLOG', 1],
    ]);
  });
});
