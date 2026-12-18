import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createStore, Provider } from 'jotai';
import type { ReactNode } from 'react';
import { MemoryRouter, Outlet, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import '../i18n/i18n';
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
import { mockFetchRoute } from '../test/setup';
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
  mockFetchRoute('/arbitrary/resources/searchsimple', []);
  mockFetchRoute('/transactions/unitfee', '125000000');
});

describe('My names', () => {
  it('lists the primary name first and sums up the account', () => {
    renderPage(['bob', 'alice', 'carol'], { primary: 'alice' });
    expect(screen.getByText('alice · Names owned: 3')).toBeInTheDocument();
    expect(rowNames()).toEqual(['alice', 'bob', 'carol']);
  });

  it('has no filter for a short list', () => {
    renderPage(['a1', 'a2', 'a3', 'a4', 'a5']);
    expect(screen.queryByRole('searchbox')).toBeNull();
  });

  it('filters a longer list', async () => {
    renderPage(['amber', 'bob', 'cedar', 'dune', 'ember', 'fern']);
    await userEvent.type(
      screen.getByRole('searchbox', { name: 'Filter names' }),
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
