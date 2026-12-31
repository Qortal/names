import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createStore, Provider } from 'jotai';
import { useGlobal } from 'qapp-core';
import type { ReactNode } from 'react';
import { MemoryRouter, Outlet, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import '../i18n/i18n';
import type { NameAuction } from '../api/auctions';
import { HubThemeProvider } from '../hub-theme';
import { History } from '../pages/History';
import { Market } from '../pages/Market';
import { MyNames } from '../pages/MyNames';
import { Settings } from '../pages/Settings';
import { PendingTxsProvider } from '../state/contexts/PendingTxsProvider';
import { GIVER } from '../test/giftFixtures';
import { makeGlobalMock } from '../test/qappCoreMock';
import { mockFetchRoute } from '../test/setup';
import { themeConfig, THEME_STORAGE_KEY } from '../theme/hubThemeConfig';
import { AuctionBox } from './market/AuctionBox';
import { SaleDialog } from './market/SaleDialog';

vi.mock('qapp-core', () =>
  import('../test/qappCoreMock').then((m) => m.qappCoreModuleMock())
);

const HOUR = 3_600_000;
const auction: NameAuction = {
  name: 'spare',
  uid: 'AUCxxxx1',
  owner: GIVER,
  created: Date.now() - HOUR,
  terms: {
    v: 1,
    start: Date.now() - HOUR,
    end: Date.now() + HOUR,
    startingBid: 5,
    extendMinutes: 5,
  },
};

const authenticateUser = vi.fn(async () => {});

function renderSignedOut(page: ReactNode, asking = false) {
  vi.mocked(useGlobal).mockReturnValue({
    auth: {
      ...makeGlobalMock().auth,
      address: null,
      name: null,
      isLoadingUser: asking,
      authenticateUser,
    },
  } as unknown as ReturnType<typeof useGlobal>);
  render(
    <Provider store={createStore()}>
      <HubThemeProvider storageKey={THEME_STORAGE_KEY} config={themeConfig}>
        <PendingTxsProvider>
          <MemoryRouter>
            <Routes>
              <Route element={<Outlet context={{}} />}>
                <Route path="/" element={page} />
              </Route>
            </Routes>
          </MemoryRouter>
        </PendingTxsProvider>
      </HubThemeProvider>
    </Provider>
  );
  return screen.getByRole('button', { name: 'Sign in' });
}

beforeEach(() => {
  authenticateUser.mockClear();
  mockFetchRoute('/arbitrary/', []);
  mockFetchRoute('/transactions/', []);
  mockFetchRoute('/transactions/unitfee', '1000000');
  mockFetchRoute('/names/', { error: 401, message: 'name unknown' });
  mockFetchRoute('/names/spare', {
    name: 'spare',
    owner: GIVER,
    isForSale: true,
    salePrice: '5',
  });
});

describe('Signed out', () => {
  // The question is asked on opening, and easily declined or missed.
  it.each<[string, ReactNode]>([
    ['My names', <MyNames />],
    ['Names for sale', <Market />],
    ['History', <History />],
    ['Settings', <Settings />],
    [
      'an auction',
      <AuctionBox
        auction={auction}
        mine={false}
        nameState={null}
        pending={false}
        purchase={null}
        primaryForSale={false}
        onBuy={async () => true}
        onList={async () => true}
        onEnded={() => {}}
      />,
    ],
    [
      'a name for sale',
      <SaleDialog
        item={{
          name: 'spare',
          price: 5,
          owner: GIVER,
          auction: null,
          listedAt: 0,
        }}
        mine={false}
        primaryForSale={false}
        pending={false}
        purchase={null}
        onBuy={async () => true}
        onCancelSale={async () => true}
        onList={async () => true}
        onClose={() => {}}
      />,
    ],
  ])('%s: Qortal can be asked again', async (_where, page) => {
    await userEvent.click(renderSignedOut(page));
    expect(screen.queryByRole('button', { name: /^Buy for/ })).toBeNull();
    // With nothing: it would take what it is given for the account.
    expect(authenticateUser.mock.calls).toEqual([[]]);
  });

  it("Settings: doesn't call a name missing that nobody asked for", () => {
    renderSignedOut(<Settings />);
    expect(screen.getByText('Not signed in')).toBeInTheDocument();
    expect(screen.queryByText('No primary name yet')).toBeNull();
  });

  it('waits while Qortal is asking', () => {
    expect(renderSignedOut(<Settings />, true)).toBeDisabled();
  });
});
