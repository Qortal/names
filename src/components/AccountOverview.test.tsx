import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createStore, Provider } from 'jotai';
import { MemoryRouter } from 'react-router-dom';
import { useGlobal } from 'qapp-core';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import '../i18n/i18n';
import { resetNamesApiCaches } from '../api/names';
import { PendingTxsContext } from '../hooks/useHandlePendingTxs';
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

const pendingContext = {
  clearPendingTxs: () => {},
  getHasAvatar: () => null,
  setHasAvatar: () => {},
};

function renderOverview(
  primaryName = 'alice',
  pendingName = 'fay',
  compact = false,
  history = false
) {
  const store = createStore();
  store.set(primaryNameAtom, primaryName);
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
        name: pendingName,
        signature: 'sig',
        timestamp: 1,
        status: 'PENDING',
        callback: () => {},
      },
    },
  } as unknown as PendingTxsState);
  render(
    <Provider store={store}>
      <PendingTxsContext.Provider value={pendingContext}>
        <MemoryRouter>
          <AccountOverview compact={compact} history={history} />
        </MemoryRouter>
      </PendingTxsContext.Provider>
    </Provider>
  );
}

function setReducedMotion(reduce: boolean) {
  window.matchMedia = ((query: string) => ({
    matches: reduce && query.includes('prefers-reduced-motion'),
    media: query,
    onchange: null,
    addListener() {},
    removeListener() {},
    addEventListener() {},
    removeEventListener() {},
    dispatchEvent: () => false,
  })) as unknown as typeof window.matchMedia;
}

function mockClipboard() {
  const writeText = vi.fn(() => Promise.resolve());
  Object.defineProperty(navigator, 'clipboard', {
    value: { writeText },
    configurable: true,
  });
  return writeText;
}

beforeEach(() => {
  resetNamesApiCaches();
  setReducedMotion(false);
  vi.mocked(useGlobal).mockReturnValue(
    makeGlobalMock({ address: ADDRESS }) as unknown as ReturnType<
      typeof useGlobal
    >
  );
});

describe('Account overview', () => {
  it('sums up the account', () => {
    renderOverview();
    const card = screen.getByRole('region', { name: 'Account overview' });
    expect(within(card).getByText('alice')).toBeInTheDocument();
    expect(within(card).getByText('Qortal name & address')).toBeInTheDocument();
    expect(within(card).getByText('Balance')).toBeInTheDocument();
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

  it('no longer lists what each action costs', () => {
    renderOverview();
    expect(screen.queryByText(/what each action costs/i)).toBeNull();
    expect(screen.queryByText('Register a name')).toBeNull();
  });

  it('reads the name and the address to screen readers', () => {
    renderOverview();
    expect(
      screen.getByRole('button', { name: `alice, ${ADDRESS}` })
    ).toBeInTheDocument();
  });

  it('turns the name into the address while it is pointed at', async () => {
    renderOverview();
    const pill = screen.getByRole('button', { name: `alice, ${ADDRESS}` });
    await userEvent.hover(pill);
    // It "decrypts" into view: scrambled first, then the address itself.
    expect(within(pill).queryByText(ADDRESS)).toBeNull();
    expect(await within(pill).findByText(ADDRESS)).toBeInTheDocument();
    await userEvent.unhover(pill);
    expect(within(pill).getByText('alice')).toBeInTheDocument();
  });

  it('turns it at once with reduced motion', async () => {
    setReducedMotion(true);
    renderOverview();
    const pill = screen.getByRole('button', { name: `alice, ${ADDRESS}` });
    await userEvent.hover(pill);
    expect(within(pill).getByText(ADDRESS)).toBeInTheDocument();
  });

  it('shows the address on keyboard focus too', async () => {
    setReducedMotion(true);
    renderOverview();
    const pill = screen.getByRole('button', { name: `alice, ${ADDRESS}` });
    act(() => pill.focus());
    expect(within(pill).getByText(ADDRESS)).toBeInTheDocument();
  });

  it('shows the address when the account has no name', async () => {
    renderOverview('');
    const pill = screen.getByRole('button', { name: ADDRESS });
    // Shown, and read to screen readers.
    expect(within(pill).getAllByText(ADDRESS)).toHaveLength(2);
  });

  it('copies the address from the pill and from its copy button', async () => {
    const writeText = mockClipboard();
    renderOverview();
    await userEvent.click(
      screen.getByRole('button', { name: `alice, ${ADDRESS}` })
    );
    expect(writeText).toHaveBeenLastCalledWith(ADDRESS);
    writeText.mockClear();
    await userEvent.click(screen.getByRole('button', { name: 'Copy address' }));
    expect(writeText).toHaveBeenLastCalledWith(ADDRESS);
  });

  it('shows the address as a QR code', async () => {
    const writeText = mockClipboard();
    renderOverview();
    await userEvent.click(
      screen.getByRole('button', { name: 'Show the address as a QR code' })
    );
    const dialog = screen.getByRole('dialog', { name: 'alice' });
    expect(
      within(dialog).getByRole('img', {
        name: `QR code of the address ${ADDRESS}`,
      })
    ).toBeInTheDocument();
    expect(dialog.querySelector('svg')).not.toBeNull();
    expect(within(dialog).getByText(ADDRESS)).toBeInTheDocument();
    await userEvent.click(
      within(dialog).getByRole('button', { name: 'Copy address' })
    );
    expect(writeText).toHaveBeenLastCalledWith(ADDRESS);
    await userEvent.click(
      within(dialog).getByRole('button', { name: 'Close' })
    );
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('leads to Settings', () => {
    renderOverview();
    expect(screen.getByRole('link', { name: 'Settings' })).toHaveAttribute(
      'href',
      '/settings'
    );
  });

  it('leads to the name history once the account has one', () => {
    renderOverview('alice', 'fay', false, true);
    const link = screen.getByRole('link', { name: 'Name history' });
    expect(link).toHaveAttribute('href', '/history');
    expect(link.closest('[inert]')).toBeNull();
    // After Settings, which keeps its place whether or not there is a history.
    expect(
      screen
        .getByRole('link', { name: 'Settings' })
        .compareDocumentPosition(link) & Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy();
  });

  it('has no way to a history the account has none of', () => {
    renderOverview();
    expect(screen.queryByRole('link', { name: 'Name history' })).toBeNull();
  });

  it('folds the way to the history away with the card', () => {
    renderOverview('alice', 'fay', true, true);
    // Folded away, it is hidden, and out of reach.
    expect(screen.queryByRole('link', { name: 'Name history' })).toBeNull();
    const link = document.querySelector('a[href="/history"]');
    expect(link?.closest('[inert]')).not.toBeNull();
    expect(
      screen.getByRole('link', { name: 'Settings' }).closest('[inert]')
    ).toBeNull();
  });

  it('shows nothing without an account', () => {
    vi.mocked(useGlobal).mockReturnValue(
      makeGlobalMock({ address: '' }) as unknown as ReturnType<typeof useGlobal>
    );
    renderOverview();
    expect(screen.queryByRole('region')).toBeNull();
  });

  describe("the primary name's avatar", () => {
    beforeEach(() => {
      mockFetchRoute('/arbitrary/resources/searchsimple', [{ name: 'alice' }]);
      mockFetchRoute('/transactions/unitfee', '1000000');
    });

    it('changes it from the card', async () => {
      renderOverview();
      const button = screen.getByRole('button', {
        name: "Change alice's avatar",
      });
      // Once the check says whether there is one.
      expect(button).toBeDisabled();
      await waitFor(() => expect(button).toBeEnabled());
      await userEvent.click(button);
      const dialog = screen.getByRole('dialog', { name: 'Avatar for alice' });
      expect(within(dialog).getByText('Current')).toBeInTheDocument();
      expect(
        within(dialog).getByRole('button', { name: 'Publish' })
      ).toBeDisabled();
      await userEvent.click(
        within(dialog).getByRole('button', { name: 'Cancel' })
      );
      expect(screen.queryByRole('dialog')).toBeNull();
    });

    it('waits while the primary name has a transaction pending', async () => {
      renderOverview('alice', 'alice');
      // The check is in, but the name is busy.
      await waitFor(() => expect(document.querySelector('img')).not.toBeNull());
      expect(
        screen.getByRole('button', { name: "Change alice's avatar" })
      ).toBeDisabled();
    });

    it('is only a picture without a primary name', () => {
      renderOverview('');
      expect(screen.queryByRole('button', { name: /avatar/ })).toBeNull();
    });
  });

  it('folds to one slim row that keeps the name and the balance', () => {
    renderOverview('alice', 'fay', true);
    const card = screen.getByRole('region', { name: 'Account overview' });
    expect(card).toHaveAttribute('data-compact');
    expect(within(card).getByText('alice')).toBeInTheDocument();
    expect(
      within(card).getByText(
        (_, el) => el?.textContent === 'Balance: 100 QORT',
        { selector: 'span' }
      )
    ).toBeInTheDocument();
    expect(
      within(card).getByRole('link', { name: 'Settings' })
    ).toBeInTheDocument();
    // The title and the figures fold away, out of reach until it opens.
    expect(
      within(card).getByText('Account overview').closest('[inert]')
    ).not.toBeNull();
    expect(within(card).getByText('Names').closest('[inert]')).not.toBeNull();
  });

  it('keeps the title and the figures within reach while open', () => {
    renderOverview('alice');
    const card = screen.getByRole('region', { name: 'Account overview' });
    expect(
      within(card).getByText('Account overview').closest('[inert]')
    ).toBeNull();
    expect(within(card).getByText('Names').closest('[inert]')).toBeNull();
  });

  it('strikes a primary name that hides characters', () => {
    const fake = `alice${String.fromCodePoint(0x2800)}`;
    renderOverview(fake);
    const pill = screen.getByRole('button', {
      name: `${fake}, name has hidden characters, ${ADDRESS}`,
    });
    expect(pill.querySelector('[data-hidden-characters]')).not.toBeNull();
  });
});
