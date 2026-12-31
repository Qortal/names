import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createStore, Provider } from 'jotai';
import { showError, useGlobal } from 'qapp-core';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import '../../i18n/i18n';
import { resetNamesApiCaches } from '../../api/names';
import { PendingTxsProvider } from '../../state/contexts/PendingTxsProvider';
import {
  balanceAtom,
  forSaleAtom,
  avatarVersionsAtom,
  ListStatus,
  Names,
  pendingTxsAtom,
  PendingTxsState,
} from '../../state/global/names';
import {
  mockFetchRoute,
  mockQortalRequest,
  qortalCallsFor,
} from '../../test/setup';
import { PendingTxsList } from '../PendingTxsList';
import { GIVER } from '../../test/giftFixtures';
import { makeGlobalMock } from '../../test/qappCoreMock';
import { NameTable } from './NameTable';

vi.mock('qapp-core', () =>
  import('../../test/qappCoreMock').then((m) => m.qappCoreModuleMock())
);

// jsdom has no layout, so the virtual list would render nothing.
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

const owned = (...names: string[]): Names[] =>
  names.map((name) => ({ name, owner: 'QTestAddress' }));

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

interface Options {
  names?: Names[];
  totalNames?: number;
  primaryName?: string;
  status?: ListStatus;
  filter?: string;
  signedIn?: boolean;
  onRetry?: () => void;
  forSale?: Array<{ name: string; salePrice: number }>;
  pending?: PendingTxsState;
  giftOffers?: Record<string, string>;
}

function renderTable(options: Options = {}) {
  const store = createStore();
  store.set(forSaleAtom, options.forSale ?? []);
  store.set(pendingTxsAtom, options.pending ?? {});
  store.set(balanceAtom, { address: 'QTestAddress', value: 100 });
  const names = options.names ?? [];
  render(
    <Provider store={store}>
      <PendingTxsProvider>
        <PendingTxsList />
        <NameTable
          names={names}
          totalNames={options.totalNames ?? names.length}
          primaryName={options.primaryName ?? ''}
          status={options.status ?? 'ready'}
          filter={options.filter ?? ''}
          signedIn={options.signedIn ?? true}
          onRetry={options.onRetry ?? (() => {})}
          registerAction={<button type="button">Register a name</button>}
          giftOffers={options.giftOffers}
          // The window scrolls the names here.
          scrollParent={null}
        />
      </PendingTxsProvider>
    </Provider>
  );
  return store;
}

/** The row's own container: the closest element holding its action buttons. */
function row(name: string): HTMLElement {
  let el: HTMLElement | null = screen.getByText(name, { selector: 'p' });
  while (el && within(el).queryAllByRole('button').length === 0) {
    el = el.parentElement;
  }
  if (!el) throw new Error(`no row for ${name}`);
  return el;
}

beforeEach(() => {
  resetNamesApiCaches();
  setPhone(false);
  mockFetchRoute('/arbitrary/resources/searchsimple', [{ name: 'alice' }]);
});

describe('NameTable states', () => {
  it('asks to sign in when there is no account', () => {
    renderTable({ signedIn: false });
    expect(
      screen.getByText('Sign in to Qortal to see your names')
    ).toBeInTheDocument();
  });

  it('shows placeholders while the first load runs', () => {
    renderTable({ status: 'loading' });
    expect(document.querySelector('[aria-busy="true"]')).not.toBeNull();
  });

  it('offers a retry when the first load failed', async () => {
    const onRetry = vi.fn();
    renderTable({ status: 'error', onRetry });
    expect(screen.getByRole('alert')).toHaveTextContent(
      'Could not load your names'
    );
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(onRetry).toHaveBeenCalledOnce();
  });

  it('suggests registering when the account has no names', () => {
    renderTable();
    expect(screen.getByText('No names yet')).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Register a name' })
    ).toBeInTheDocument();
  });

  it('says when the filter matches nothing', () => {
    renderTable({ names: [], totalNames: 3, filter: 'zzz' });
    expect(screen.getByText('No names match “zzz”')).toBeInTheDocument();
  });

  it('strikes an owned name that hides characters', () => {
    const fake = `alice${String.fromCodePoint(0x2800)}`;
    renderTable({ names: owned(fake, 'bob') });
    const struck = document.querySelectorAll('[data-hidden-characters]');
    expect(struck).toHaveLength(1);
    expect(struck[0]).toHaveTextContent(`${fake}, name has hidden characters`);
  });
});

describe('NameTable guards', () => {
  it('locks the primary name while the account owns others', async () => {
    renderTable({ names: owned('alice', 'bob'), primaryName: 'alice' });
    expect(within(row('alice')).getByText('Primary')).toBeInTheDocument();
    expect(
      within(row('alice')).getByRole('button', { name: 'Update' })
    ).toBeDisabled();
    expect(
      within(row('alice')).getByRole('button', { name: 'Sell' })
    ).toBeDisabled();
    expect(
      within(row('bob')).getByRole('button', { name: 'Update' })
    ).toBeEnabled();
    expect(
      within(row('bob')).getByRole('button', { name: 'Sell' })
    ).toBeEnabled();
  });

  it('counts every owned name, not just the filtered ones', () => {
    renderTable({
      names: owned('alice'),
      totalNames: 2,
      primaryName: 'alice',
      filter: 'ali',
    });
    expect(
      within(row('alice')).getByRole('button', { name: 'Sell' })
    ).toBeDisabled();
  });

  it('lets the only name be updated and sold, even when it is primary', () => {
    renderTable({ names: owned('alice'), primaryName: 'alice' });
    expect(
      within(row('alice')).getByRole('button', { name: 'Update' })
    ).toBeEnabled();
    expect(
      within(row('alice')).getByRole('button', { name: 'Sell' })
    ).toBeEnabled();
    // Orange text reads below 4.5:1 in the light themes; the chip marks the name.
    for (const button of within(row('alice')).getAllByRole('button')) {
      expect(button).not.toHaveClass('MuiButton-colorWarning');
    }
  });

  it('shows the price of a name for sale, and only allows cancelling', () => {
    renderTable({
      names: owned('carol'),
      forSale: [{ name: 'carol', salePrice: 12.5 }],
    });
    expect(
      within(row('carol')).getByText(/For sale · 12.5 QORT/)
    ).toBeInTheDocument();
    expect(
      within(row('carol')).getByRole('button', { name: 'Update' })
    ).toBeDisabled();
    expect(
      within(row('carol')).queryByRole('button', { name: 'Sell' })
    ).toBeNull();
    expect(
      within(row('carol')).getByRole('button', { name: 'Cancel sell' })
    ).toBeEnabled();
  });

  it('disables every action on a name with a pending transaction', async () => {
    renderTable({
      names: owned('alice', 'dave'),
      pending: {
        SELL_NAME: {
          sig: {
            type: 'SELL_NAME',
            name: 'dave',
            signature: 'sig',
            timestamp: 1,
            status: 'PENDING',
          },
        },
      } as unknown as PendingTxsState,
    });
    expect(screen.getByText('Listing dave for sale')).toBeInTheDocument();
    await waitFor(() =>
      expect(
        within(row('alice')).getByRole('button', { name: 'Update avatar' })
      ).toBeEnabled()
    );
    for (const button of within(row('dave')).getAllByRole('button')) {
      expect(button).toBeDisabled();
    }
  });

  it('disables them while Hub is asking about the name', async () => {
    let answer: (tx: object) => void = () => {};
    mockQortalRequest(
      'CANCEL_SELL_NAME',
      () => new Promise((_, reject) => (answer = reject))
    );
    renderTable({
      names: owned('alice', 'dave'),
      forSale: [{ name: 'dave', salePrice: 5 }],
    });
    const cancel = within(row('dave')).getByRole('button', {
      name: 'Cancel sell',
    });
    await userEvent.click(cancel);
    expect(cancel).toBeDisabled();
    expect(
      within(row('alice')).getByRole('button', { name: 'Sell' })
    ).toBeEnabled();
    await act(async () => answer({ error: 'User declined request' }));
    expect(cancel).toBeEnabled();
  });

  it('locks the primary name while a second one is on its way', () => {
    renderTable({
      names: owned('alice'),
      primaryName: 'alice',
      pending: {
        REGISTER_NAME: {
          sig: {
            type: 'REGISTER_NAME',
            name: 'bob',
            signature: 'sig',
            timestamp: 1,
            status: 'PENDING',
          },
        },
      } as unknown as PendingTxsState,
    });
    for (const name of ['Sell', 'Update'])
      expect(within(row('alice')).getByRole('button', { name })).toBeDisabled();
  });

  it('holds nothing back for a transaction that got stuck', () => {
    renderTable({
      names: owned('alice', 'dave'),
      primaryName: 'alice',
      pending: {
        SELL_NAME: {
          sig: {
            type: 'SELL_NAME',
            name: 'dave',
            signature: 'sig',
            timestamp: 1,
            status: 'STUCK',
          },
        },
      } as unknown as PendingTxsState,
    });
    expect(
      screen.getByText(
        'Listing dave for sale · held up: it may never go through, and then costs nothing'
      )
    ).toBeInTheDocument();
    expect(
      within(row('dave')).getByRole('button', { name: 'Sell' })
    ).toBeEnabled();
  });

  it('labels the avatar button from one batched search', async () => {
    renderTable({ names: owned('alice', 'bob') });
    await waitFor(() =>
      expect(
        within(row('alice')).getByRole('button', { name: 'Update avatar' })
      ).toBeEnabled()
    );
    expect(
      within(row('bob')).getByRole('button', { name: 'Set avatar' })
    ).toBeEnabled();
  });
});

describe('Sell dialog', () => {
  it('shows the listing fee next to the price', async () => {
    mockFetchRoute('/transactions/unitfee', (url) =>
      url.searchParams.get('txType') === 'SELL_NAME' ? '1000000' : '125000000'
    );
    renderTable({ names: owned('bob') });
    await userEvent.click(
      within(row('bob')).getByRole('button', { name: 'Sell' })
    );
    expect(
      await screen.findByText(`Listing fee: ${(0.01).toLocaleString()} QORT`)
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Continue' })).toBeDisabled();
  });
});

describe('Update dialog', () => {
  it('renames a name through both steps', async () => {
    mockFetchRoute('/transactions/unitfee', '1000000');
    mockFetchRoute('/names/', { error: 401, message: 'name unknown' });
    mockQortalRequest('UPDATE_NAME', (request) => ({
      signature: 'sig-update',
      name: request.oldName,
      newName: request.newName,
      creatorAddress: 'QTestAddress',
    }));
    renderTable({ names: owned('bob') });
    await userEvent.click(
      within(row('bob')).getByRole('button', { name: 'Update' })
    );
    await userEvent.click(screen.getByRole('button', { name: 'Continue' }));
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByText('New name for bob')).toBeInTheDocument();
    await userEvent.type(
      within(dialog).getByLabelText('Choose new name'),
      'bobby'
    );
    expect(
      await within(dialog).findByText('bobby is available')
    ).toBeInTheDocument();
    await userEvent.click(
      within(dialog).getByRole('button', { name: 'Continue' })
    );
    await waitFor(() =>
      expect(qortalCallsFor('UPDATE_NAME')).toEqual([
        { action: 'UPDATE_NAME', newName: 'bobby', oldName: 'bob' },
      ])
    );
  });
});

describe('Avatar dialog', () => {
  it("previews the picked image and publishes it as the name's avatar", async () => {
    mockFetchRoute('/transactions/unitfee', '1000000');
    mockQortalRequest('PUBLISH_QDN_RESOURCE', true);
    const store = renderTable({ names: owned('bob') });
    const button = await within(row('bob')).findByRole('button', {
      name: 'Set avatar',
    });
    expect(button).toBeEnabled();
    await userEvent.click(button);
    const dialog = screen.getByRole('dialog', { name: 'Avatar for bob' });
    expect(within(dialog).getByText('None yet')).toBeInTheDocument();
    expect(
      within(dialog).getByRole('button', { name: 'Publish' })
    ).toBeDisabled();
    await userEvent.click(
      within(dialog).getByRole('button', { name: 'pick test image' })
    );
    expect(within(dialog).getByText('How it will look')).toBeInTheDocument();
    expect(
      within(dialog).getByRole('button', { name: 'Choose another image' })
    ).toBeInTheDocument();
    await userEvent.click(
      within(dialog).getByRole('button', { name: 'Publish' })
    );
    await waitFor(() =>
      expect(qortalCallsFor('PUBLISH_QDN_RESOURCE')).toEqual([
        {
          action: 'PUBLISH_QDN_RESOURCE',
          base64: 'UklGRg==',
          service: 'THUMBNAIL',
          identifier: 'qortal_avatar',
          name: 'bob',
        },
      ])
    );
    await waitFor(() =>
      expect(store.get(avatarVersionsAtom)).toEqual({ bob: 1 })
    );
  });

  describe('a picture that can not be the avatar', () => {
    const open = async () => {
      mockFetchRoute('/transactions/unitfee', '1000000');
      renderTable({ names: owned('bob') });
      await userEvent.click(
        await within(row('bob')).findByRole('button', { name: 'Set avatar' })
      );
      const dialog = screen.getByRole('dialog', { name: 'Avatar for bob' });
      return {
        dialog,
        pick: (name: string, type: string, bytes: number) =>
          userEvent.upload(
            within(dialog).getByLabelText('test file'),
            new File(['x'.repeat(bytes)], name, { type })
          ),
        publish: within(dialog).getByRole('button', { name: 'Publish' }),
      };
    };

    it("says so when the browser can't show it", async () => {
      const { dialog, pick, publish } = await open();
      await pick('me.png', 'image/png', 10);
      await waitFor(() => expect(publish).toBeEnabled());
      const decode = vi
        .spyOn(HTMLImageElement.prototype, 'decode')
        .mockRejectedValue(new DOMException('', 'EncodingError'));
      // However big it is: a smaller one couldn't be used either.
      await pick('me.heic', 'image/heic', 600 * 1024);
      expect(
        await within(dialog).findByText(
          "This picture can't be used. Choose a JPG, PNG, WebP or GIF"
        )
      ).toBeInTheDocument();
      expect(publish).toBeDisabled();
      decode.mockResolvedValue(undefined);
      await pick('me.png', 'image/png', 10);
      await waitFor(() => expect(publish).toBeEnabled());
      expect(within(dialog).queryByText(/can't be used/)).toBeNull();
    });

    it.each([
      // The picker leaves this one out, and tells nobody.
      ['an animation', 'me.gif', 'image/gif'],
      ['another picture', 'me.png', 'image/png'],
    ])('says so when %s is too big', async (_what, name, type) => {
      const { dialog, pick, publish } = await open();
      await pick('me.png', 'image/png', 10);
      await waitFor(() => expect(publish).toBeEnabled());
      await pick(name, type, 500 * 1024 + 1);
      expect(
        await within(dialog).findByText(
          'This picture is over 500 KB. Choose a smaller one'
        )
      ).toBeInTheDocument();
      expect(publish).toBeDisabled();
    });

    it('says so for what was dropped beside something else', async () => {
      const { dialog, pick, publish } = await open();
      const drop = (...files: File[]) =>
        fireEvent.drop(within(dialog).getByTestId('image-picker'), {
          dataTransfer: { files },
        });
      const notes = new File(['x'], 'notes.txt', { type: 'text/plain' });
      const film = new File(['x'.repeat(600 * 1024)], 'me.gif', {
        type: 'image/gif',
      });
      await pick('me.png', 'image/png', 10);
      await waitFor(() => expect(publish).toBeEnabled());
      // The picker takes the first picture among them.
      drop(notes, film);
      expect(within(dialog).getByText(/is over 500 KB/)).toBeInTheDocument();
      expect(publish).toBeDisabled();
      drop(notes);
      expect(within(dialog).getByText(/can't be used/)).toBeInTheDocument();
    });

    it.each([
      [
        'Qortal refused it',
        { error: 'Insufficient balance' },
        ['Unable to publish avatar: Insufficient balance'],
      ],
      ['they said no', { error: { cancelled: true } }, []],
    ])('says why when %s', async (_why, answer, says) => {
      vi.mocked(showError).mockClear();
      mockQortalRequest('PUBLISH_QDN_RESOURCE', () => {
        throw answer;
      });
      const { pick, publish } = await open();
      await pick('me.png', 'image/png', 10);
      await waitFor(() => expect(publish).toBeEnabled());
      await userEvent.click(publish);
      await waitFor(() => expect(publish).toBeEnabled());
      expect(qortalCallsFor('PUBLISH_QDN_RESOURCE')).toHaveLength(1);
      expect(vi.mocked(showError).mock.calls.map(([text]) => text)).toEqual(
        says
      );
    });
  });
});

describe('NameTable on a phone', () => {
  it('puts the actions in a menu with the same guards', async () => {
    setPhone(true);
    renderTable({
      names: owned('carol'),
      forSale: [{ name: 'carol', salePrice: 3 }],
    });
    await userEvent.click(screen.getByRole('button', { name: 'More actions' }));
    const menu = screen.getByRole('menu');
    expect(
      within(menu).getByRole('menuitem', { name: 'Update' })
    ).toHaveAttribute('aria-disabled', 'true');
    expect(
      within(menu).getByRole('menuitem', { name: 'Cancel sell' })
    ).not.toHaveAttribute('aria-disabled');
    expect(
      within(menu).getByRole('menuitem', { name: 'Give' })
    ).toHaveAttribute('aria-disabled', 'true');
  });

  it('keeps the row lit while its menu is open', async () => {
    setPhone(true);
    renderTable({ names: owned('carol', 'dave') });
    // Found before the menu opens and hides the page from queries.
    const carol = row('carol');
    const dave = row('dave');
    await userEvent.click(
      within(carol).getByRole('button', { name: 'More actions' })
    );
    expect(carol).toHaveAttribute('data-active');
    expect(dave).not.toHaveAttribute('data-active');
    await userEvent.keyboard('{Escape}');
    await waitFor(() => expect(carol).not.toHaveAttribute('data-active'));
  });
});

/** A name the account registers, waiting for its block. */
const registering = (name: string) =>
  ({
    REGISTER_NAME: {
      sig: {
        type: 'REGISTER_NAME',
        name,
        signature: 'sig',
        timestamp: 1,
        status: 'PENDING',
      },
    },
  }) as unknown as PendingTxsState;

describe("The primary name's buttons", () => {
  const WHY =
    "Qortal can't update, sell or give away your primary name while you own other names";
  const button = (name: string, label: string) =>
    within(row(name)).getByRole('button', { name: label });

  it('say why they are off while the account owns other names', async () => {
    renderTable({ names: owned('alice', 'spare'), primaryName: 'alice' });
    const off = within(row('alice')).getAllByLabelText(WHY);
    expect(off.map((el) => el.textContent)).toEqual(['Update', 'Sell', 'Give']);
    for (const label of ['Update', 'Sell', 'Give'])
      expect(button('alice', label)).toBeDisabled();
    expect(within(row('spare')).queryByLabelText(WHY)).toBeNull();
    // A quick tap is enough: a touch screen has no hovering.
    fireEvent.touchStart(off[2]);
    fireEvent.touchEnd(off[2]);
    fireEvent.click(off[2]);
    expect(await screen.findByRole('tooltip')).toHaveTextContent(WHY);
    // The next tap elsewhere closes it.
    fireEvent.mouseLeave(off[2]);
    await waitFor(() => expect(screen.queryByRole('tooltip')).toBeNull());
  });

  it('are on while it is the only one', () => {
    renderTable({ names: owned('alice'), primaryName: 'alice' });
    for (const label of ['Update', 'Sell', 'Give'])
      expect(button('alice', label)).toBeEnabled();
    expect(screen.queryByLabelText(WHY)).toBeNull();
  });

  it('are off, with the reason, once a second name is on its way', () => {
    renderTable({
      names: owned('alice'),
      primaryName: 'alice',
      pending: registering('newname'),
    });
    for (const label of ['Update', 'Sell', 'Give'])
      expect(button('alice', label)).toBeDisabled();
    expect(within(row('alice')).getAllByLabelText(WHY)).toHaveLength(3);
  });

  it('have the reason in the menu on a phone', async () => {
    setPhone(true);
    renderTable({ names: owned('alice', 'spare'), primaryName: 'alice' });
    const [alice, spare] = [row('alice'), row('spare')];
    const openMenu = async (of: HTMLElement) => {
      await userEvent.click(
        within(of).getByRole('button', { name: 'More actions' })
      );
      return screen.getByRole('menu');
    };
    let menu = await openMenu(alice);
    expect(menu).toHaveAccessibleDescription(WHY);
    expect(within(menu).getByText(WHY)).toBeInTheDocument();
    for (const name of ['Update', 'Sell', 'Give'])
      expect(within(menu).getByRole('menuitem', { name })).toHaveAttribute(
        'aria-disabled',
        'true'
      );
    await userEvent.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('menu')).toBeNull());

    menu = await openMenu(spare);
    expect(menu).not.toHaveAttribute('aria-describedby');
    expect(within(menu).queryByText(WHY)).toBeNull();
  });
});

describe('Giving a name', () => {
  const give = (name: string) =>
    within(row(name)).getByRole('button', { name: 'Give' });

  it('offers a secondary name, not the primary beside it, one for sale or one already offered', () => {
    renderTable({
      names: owned('alice', 'spare', 'sold', 'extra'),
      primaryName: 'alice',
      forSale: [{ name: 'sold', salePrice: 5 }],
      giftOffers: { extra: 'Friend' },
    });
    expect(give('spare')).toBeEnabled();
    expect(give('alice')).toBeDisabled();
    expect(give('sold')).toBeDisabled();
    expect(give('extra')).toBeDisabled();
    expect(
      within(row('extra')).getByText('Offered to Friend')
    ).toBeInTheDocument();
  });

  it('needs a primary name to publish the offer under', () => {
    renderTable({ names: owned('spare') });
    expect(give('spare')).toBeDisabled();
  });

  it('waits while a transaction for the name is pending', () => {
    renderTable({
      names: owned('alice', 'spare'),
      primaryName: 'alice',
      pending: {
        SELL_NAME: {
          sig: {
            type: 'SELL_NAME',
            name: 'spare',
            signature: 'sig',
            timestamp: 1,
            status: 'PENDING',
          },
        },
      } as unknown as PendingTxsState,
    });
    expect(give('spare')).toBeDisabled();
  });

  it('opens the give dialog for the name', async () => {
    mockFetchRoute('/transactions/unitfee', '1000000');
    renderTable({ names: owned('alice', 'spare'), primaryName: 'alice' });
    await userEvent.click(give('spare'));
    expect(
      screen.getByRole('dialog', { name: 'Give spare' })
    ).toBeInTheDocument();
  });

  it.each([false, true])(
    "warns before the account's only name is given (on a phone: %s)",
    async (phone) => {
      setPhone(phone);
      mockFetchRoute('/transactions/unitfee', '1000000');
      renderTable({ names: owned('alice'), primaryName: 'alice' });
      const press = async () => {
        if (phone)
          await userEvent.click(
            screen.getByRole('button', { name: 'More actions' })
          );
        await userEvent.click(
          screen.getByRole(phone ? 'menuitem' : 'button', { name: 'Give' })
        );
        return screen.findByRole('dialog', { name: 'Warning' });
      };
      let warning = await press();
      expect(
        within(warning).getByText('Caution when giving away your primary name')
      ).toBeInTheDocument();
      expect(
        within(warning).getByText(
          'alice is your only name: once it is accepted, your account has no name.'
        )
      ).toBeInTheDocument();
      // A password opens an account, not a name: said before anything is given.
      for (const [part, text] of [
        ['What goes to the new owner', 'alice and everything published'],
        ['What stays with this account', 'no longer logs you in as alice'],
        ['What no longer opens', 'Q-Mail and private files under alice'],
      ])
        expect(
          within(warning).getByRole('region', { name: part })
        ).toHaveTextContent(text);
      expect(within(warning).getByRole('alert')).toHaveTextContent(
        /^If you are an admin of a private group, giving this name away will remove your group keys.+If you are the group's only admin, make another member an admin first/
      );
      await userEvent.click(
        within(warning).getByRole('button', { name: 'Cancel' })
      );
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

      warning = await press();
      await userEvent.click(
        within(warning).getByRole('button', { name: 'Continue' })
      );
      expect(
        await screen.findByRole('dialog', { name: 'Give alice' })
      ).toBeInTheDocument();
    }
  );
});

describe('Auctions', () => {
  it("shows a name's auction on its row, keeps the name as bidders saw it, and opens it in place", async () => {
    // A listing names its owner by a full address.
    vi.mocked(useGlobal).mockReturnValue(
      makeGlobalMock({ address: GIVER }) as unknown as ReturnType<
        typeof useGlobal
      >
    );
    const now = Date.now();
    mockFetchRoute(/^\/arbitrary\/resources\/search$/, (url) =>
      url.searchParams.get('identifier') === 'q-store-nameauction'
        ? [
            {
              name: 'spare',
              identifier: 'q-store-nameauction',
              created: now - 1000,
              metadata: {
                title: 'Name auction',
                description: `nameauc:AUCxxxx1;s:${now - 1000};e:${now + 2 * 86_400_000 + 60_000};b:10;x:5;o:${GIVER}`,
              },
            },
            {
              name: 'gone',
              identifier: 'q-store-nameauction',
              created: now - 3 * 86_400_000,
              metadata: {
                title: 'Name auction',
                description: `nameauc:AUCxxxx3;s:${now - 3 * 86_400_000};e:${now - 3_600_000};b:10;x:5;o:${GIVER}`,
              },
            },
            // A listing by an earlier owner doesn't count.
            {
              name: 'alice',
              identifier: 'q-store-nameauction',
              created: now - 1000,
              metadata: {
                title: 'Name auction',
                description: `nameauc:AUCxxxx2;s:${now - 1000};e:${now + 86_400_000};b:10;x:5;o:QSomeoneE1sexxxxxxxxxxxxxxxxxxxxxx`,
              },
            },
          ]
        : []
    );
    mockFetchRoute('/names/spare', {
      name: 'spare',
      owner: GIVER,
      isForSale: false,
    });
    renderTable({
      names: owned('alice', 'spare', 'gone'),
      primaryName: 'alice',
    });
    expect(
      await screen.findByText('In an auction · Ends in 2 days')
    ).toBeInTheDocument();
    expect(within(row('gone')).getByText('Auction ended')).toBeInTheDocument();
    const spare = row('spare');
    // Renaming, selling or giving it would pull it from under its bidders.
    expect(
      within(spare).getByRole('button', { name: 'Update' })
    ).toBeDisabled();
    expect(within(spare).getByRole('button', { name: 'Give' })).toBeDisabled();
    expect(within(spare).queryByRole('button', { name: 'Sell' })).toBeNull();
    expect(
      within(row('alice')).queryByRole('button', { name: 'View auction' })
    ).toBeNull();
    await userEvent.click(
      within(spare).getByRole('button', { name: 'View auction' })
    );
    const dialog = await screen.findByRole('dialog', { name: 'spare' });
    expect(
      await within(dialog).findByRole('button', { name: 'End auction' })
    ).toBeInTheDocument();
  });
});
