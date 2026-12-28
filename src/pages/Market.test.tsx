import {
  act,
  cleanup,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createStore, Provider } from 'jotai';
import type { ReactNode } from 'react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import '../i18n/i18n';
import { resetAuctionCaches } from '../api/auctions';
import { resetNamesApiCaches } from '../api/names';
import { HubThemeProvider } from '../hub-theme';
import {
  applyTxAtom,
  balanceAtom,
  forSaleAtom,
  forSaleStatusAtom,
  namesAtom,
  pendingTxsAtom,
  primaryNameAtom,
  untrackTxAtom,
  type NamesForSale,
  type NameTransactions,
  type PendingTxsState,
} from '../state/global/names';
import {
  fetchCallsFor,
  mockFetchRoute,
  mockQortalRequest,
  qortalCalls,
  qortalCallsFor,
} from '../test/setup';
import { themeConfig, THEME_STORAGE_KEY } from '../theme/hubThemeConfig';
import { Market } from './Market';

vi.mock('qapp-core', () =>
  import('../test/qappCoreMock').then((m) => m.qappCoreModuleMock())
);

// Every card at once, keyed as the real grid keys them.
vi.mock('react-virtuoso', () => ({
  VirtuosoGrid: <T,>({
    data,
    itemContent,
    computeItemKey,
  }: {
    data: T[];
    itemContent: (index: number, item: T) => ReactNode;
    computeItemKey: (index: number, item: T) => string;
  }) => (
    <div>
      {data.map((item, i) => (
        <div key={computeItemKey(i, item)}>{itemContent(i, item)}</div>
      ))}
    </div>
  ),
}));

const ME = 'QTestAddress';
const SELLER = 'QSe11erAddressxxxxxxxxxxxxxxxxxxx';
const DAY = 86_400_000;

const LISTINGS: NamesForSale[] = [
  { name: 'cheap', owner: SELLER, salePrice: '2.5' as never },
  { name: 'pricey', owner: SELLER, salePrice: 500 },
  { name: 'mine', owner: ME, salePrice: 9 },
];

/** A purchase from this session that no block has yet. */
const purchaseOf = (
  name: string,
  status: NameTransactions['status'] = 'PENDING'
) =>
  ({
    type: 'BUY_NAME',
    name,
    signature: 'sig',
    creatorAddress: ME,
    timestamp: 1,
    status,
  }) as NameTransactions;

interface Setup {
  url?: string;
  listings?: NamesForSale[];
  names?: string[];
  primaryName?: string;
  pendingTxs?: PendingTxsState;
  balance?: number;
}

function renderMarket({
  url = '/market',
  listings = LISTINGS,
  names = ['alice', 'mine'],
  primaryName = 'alice',
  pendingTxs = {},
  balance = 100,
}: Setup = {}) {
  const store = createStore();
  store.set(forSaleAtom, listings);
  store.set(forSaleStatusAtom, 'ready');
  store.set(
    namesAtom,
    names.map((name) => ({ name, owner: ME }))
  );
  store.set(primaryNameAtom, primaryName);
  store.set(pendingTxsAtom, pendingTxs);
  store.set(balanceAtom, { address: ME, value: balance });
  render(
    <Provider store={store}>
      <HubThemeProvider storageKey={THEME_STORAGE_KEY} config={themeConfig}>
        <MemoryRouter initialEntries={[url]}>
          <Market />
        </MemoryRouter>
      </HubThemeProvider>
    </Provider>
  );
  return store;
}

/** Core's answer for one name, as /names/<name> gives it. */
function nameState(name: string) {
  const listing = LISTINGS.find((item) => item.name === name);
  if (name === 'auctioned')
    return { name, owner: SELLER, isForSale: false, salePrice: null };
  if (!listing) return { error: 401, message: 'name unknown' };
  return {
    name,
    owner: listing.owner,
    isForSale: true,
    salePrice: String(listing.salePrice),
  };
}

beforeEach(() => {
  resetNamesApiCaches();
  resetAuctionCaches();
  mockFetchRoute('/names', (url) =>
    nameState(decodeURIComponent(url.pathname.slice('/names/'.length)))
  );
  mockFetchRoute('/names/primary', (url) =>
    url.pathname.endsWith(SELLER) ? { name: 'Shopkeeper' } : {}
  );
  mockFetchRoute('/transactions/unitfee', '1000000');
  mockFetchRoute('/transactions/search', [
    { type: 'SELL_NAME', name: 'cheap', timestamp: 3000 },
    { type: 'SELL_NAME', name: 'pricey', timestamp: 2000 },
  ]);
  mockFetchRoute('/arbitrary/resources/search', []);
  mockFetchRoute('/arbitrary/resources/searchsimple', []);
});

const cardNames = () =>
  screen.getAllByRole('article').map((card) => card.getAttribute('aria-label'));

describe('Names for sale', () => {
  it('opens filtered to the name a link points at', () => {
    renderMarket({ url: '/market?name=bob%20smith' });
    expect(screen.getByPlaceholderText('Search names for sale')).toHaveValue(
      'bob smith'
    );
  });

  it('opens unfiltered otherwise, its search where every page has one', () => {
    renderMarket();
    const search = screen.getByRole('searchbox', {
      name: 'Search names for sale',
    });
    expect(search).toHaveValue('');
    expect(search.closest('[data-page-search]')).not.toBeNull();
  });

  it('shows each name as a card with its seller and price, newest listing first', async () => {
    renderMarket();
    expect(screen.getByText('3 names for sale')).toBeInTheDocument();
    await waitFor(() =>
      expect(cardNames()).toEqual(['cheap', 'pricey', 'mine'])
    );
    const cheap = screen.getByRole('article', { name: 'cheap' });
    expect(within(cheap).getByText('2.5')).toBeInTheDocument();
    expect(await within(cheap).findByText('By Shopkeeper')).toBeInTheDocument();
    expect(
      within(cheap).getByRole('button', { name: 'Buy: cheap' })
    ).toBeInTheDocument();
    const mine = screen.getByRole('article', { name: 'mine' });
    expect(within(mine).getByText('Yours')).toBeInTheDocument();
    expect(
      within(mine).getByRole('button', { name: 'Manage: mine' })
    ).toBeInTheDocument();
  });

  it('sorts and filters', async () => {
    renderMarket();
    await waitFor(() =>
      expect(cardNames()).toEqual(['cheap', 'pricey', 'mine'])
    );
    await userEvent.click(screen.getByRole('combobox', { name: 'Sort by' }));
    await userEvent.click(
      screen.getByRole('option', { name: 'Price: high to low' })
    );
    expect(cardNames()).toEqual(['pricey', 'mine', 'cheap']);
    await userEvent.type(screen.getByRole('searchbox'), 'PRI');
    await waitFor(() => expect(cardNames()).toEqual(['pricey']));
    expect(screen.getByText('Showing 1 of 3')).toBeInTheDocument();
    await userEvent.type(screen.getByRole('searchbox'), 'zzz');
    expect(
      await screen.findByText('No names for sale match “PRIzzz”')
    ).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Show all' }));
    expect(cardNames()).toHaveLength(3);
  });

  it('keeps its filter and order after leaving the page', async () => {
    const store = renderMarket();
    await userEvent.click(screen.getByRole('combobox', { name: 'Sort by' }));
    await userEvent.click(
      screen.getByRole('option', { name: 'Price: high to low' })
    );
    await userEvent.click(screen.getByRole('button', { name: 'Buy now' }));
    cleanup();
    render(
      <Provider store={store}>
        <HubThemeProvider storageKey={THEME_STORAGE_KEY} config={themeConfig}>
          <MemoryRouter initialEntries={['/market']}>
            <Market />
          </MemoryRouter>
        </HubThemeProvider>
      </Provider>
    );
    expect(screen.getByRole('combobox', { name: 'Sort by' })).toHaveTextContent(
      'Price: high to low'
    );
    expect(screen.getByRole('button', { name: 'Buy now' })).toHaveAttribute(
      'aria-pressed',
      'true'
    );
  });

  it('opens a linked name once it is listed', async () => {
    renderMarket({ url: '/market?name=pricey' });
    expect(
      await screen.findByRole('dialog', { name: 'pricey' })
    ).toBeInTheDocument();
  });

  it('strikes a name and a seller that hide characters', async () => {
    const blank = String.fromCodePoint(0x2800);
    const fake = `cheap${blank}`;
    mockFetchRoute('/names/primary', (url) =>
      url.pathname.endsWith(SELLER) ? { name: `Shopkeeper${blank}` } : {}
    );
    renderMarket({ listings: [{ name: fake, owner: SELLER, salePrice: 3 }] });
    const card = screen.getByRole('article', {
      name: `${fake}, name has hidden characters`,
    });
    // The name, then the seller once it is looked up.
    await waitFor(() =>
      expect(card.querySelectorAll('[data-hidden-characters]')).toHaveLength(2)
    );
    expect(within(card).getByRole('heading')).toHaveTextContent(
      `${fake}, name has hidden characters`
    );
    expect(
      within(card).getByRole('button', {
        name: `Buy: ${fake}, name has hidden characters`,
      })
    ).toBeInTheDocument();
  });
});

describe('Buying', () => {
  it('shows price, fee, total and balance, then sends BUY_NAME with the name only', async () => {
    mockQortalRequest('BUY_NAME', {
      signature: 'sig',
      type: 'BUY_NAME',
      name: 'cheap',
      creatorAddress: ME,
    });
    renderMarket();
    await userEvent.click(
      await screen.findByRole('button', { name: 'Buy: cheap' })
    );
    const dialog = screen.getByRole('dialog', { name: 'cheap' });
    expect(within(dialog).getByText('What comes with it')).toBeInTheDocument();
    const buy = await within(dialog).findByRole('button', {
      name: 'Buy for 2.5 QORT',
    });
    expect(within(dialog).getByText('2.51 QORT')).toBeInTheDocument();
    expect(within(dialog).getByText('100 QORT')).toBeInTheDocument();
    expect(
      within(dialog).getByText(
        "Qortal will ask you to confirm the payment. A purchase can't be undone."
      )
    ).toBeInTheDocument();
    await waitFor(() => expect(buy).toBeEnabled());
    expect(fetchCallsFor('/names/cheap')).toEqual(['/names/cheap']);
    await userEvent.click(buy);
    await waitFor(() =>
      expect(qortalCallsFor('BUY_NAME')).toEqual([
        { action: 'BUY_NAME', nameForSale: 'cheap' },
      ])
    );
    // Once sent, the purchase waits for its block.
    expect(
      await within(dialog).findByText(
        'Your purchase is waiting for the next block'
      )
    ).toBeInTheDocument();
  });

  describe('what changed since it was opened', () => {
    const open = async () => {
      mockQortalRequest('BUY_NAME', { signature: 'sig', name: 'cheap' });
      renderMarket();
      await userEvent.click(
        await screen.findByRole('button', { name: 'Buy: cheap' })
      );
      const dialog = screen.getByRole('dialog', { name: 'cheap' });
      const buy = await within(dialog).findByRole('button', {
        name: 'Buy for 2.5 QORT',
      });
      await waitFor(() => expect(buy).toBeEnabled());
      return { dialog, buy };
    };

    it('shows a new price, and buys at that one only when asked again', async () => {
      const { dialog, buy } = await open();
      // The seller took it off sale and listed it again, for more.
      mockFetchRoute('/names/cheap', {
        ...nameState('cheap'),
        salePrice: '50',
      });
      await userEvent.click(buy);
      expect(
        await within(dialog).findByText(
          'The price has changed to 50 QORT. Nothing was bought'
        )
      ).toBeInTheDocument();
      expect(qortalCallsFor('BUY_NAME')).toEqual([]);
      const again = within(dialog).getByRole('button', {
        name: 'Buy for 50 QORT',
      });
      await waitFor(() => expect(again).toBeEnabled());
      await userEvent.click(again);
      await waitFor(() => expect(qortalCallsFor('BUY_NAME')).toHaveLength(1));
      expect(
        within(dialog).queryByText(/The price has changed/)
      ).not.toBeInTheDocument();
    });

    it.each([
      [
        'it is off sale',
        { ...nameState('cheap'), isForSale: false },
        "It's no longer for sale",
      ],
      [
        'somebody else has it',
        { ...nameState('cheap'), owner: 'QSomeoneE1sexxxxxxxxxxxxxxxxxxxxx' },
        'It has changed hands since the list was loaded',
      ],
      [
        "the node can't say",
        () => new Response('busy', { status: 500 }),
        "Your node couldn't check the price, so nothing was bought. Try again",
      ],
    ])('buys nothing when %s', async (_when, state, says) => {
      const { dialog, buy } = await open();
      mockFetchRoute('/names/cheap', state);
      await userEvent.click(buy);
      expect(await within(dialog).findByText(says)).toBeInTheDocument();
      expect(qortalCallsFor('BUY_NAME')).toEqual([]);
    });
  });

  it("says that it's yours once a block has your purchase", async () => {
    const tx = purchaseOf('cheap');
    const store = renderMarket({
      url: '/market?name=cheap',
      pendingTxs: { BUY_NAME: { sig: tx } },
    });
    const dialog = await screen.findByRole('dialog', { name: 'cheap' });
    await within(dialog).findByText(
      'Your purchase is waiting for the next block'
    );
    mockFetchRoute('/names/cheap', {
      ...nameState('cheap'),
      owner: ME,
      isForSale: false,
    });
    act(() => {
      store.set(applyTxAtom, tx);
      store.set(untrackTxAtom, tx);
    });
    expect(
      await within(dialog).findByText('The name is yours now')
    ).toBeInTheDocument();
    expect(within(dialog).queryByText(/It has changed hands/)).toBeNull();
  });

  it("doesn't call a purchase sent when no answer came", async () => {
    renderMarket({
      url: '/market?name=cheap',
      pendingTxs: { BUY_NAME: { sig: purchaseOf('cheap', 'UNANSWERED') } },
    });
    const dialog = await screen.findByRole('dialog', { name: 'cheap' });
    expect(
      await within(dialog).findByText(/^Qortal didn't answer in time/)
    ).toBeInTheDocument();
    expect(
      within(dialog).queryByText('Your purchase is waiting for the next block')
    ).toBeNull();
    // Another one could buy it twice, or at another price.
    expect(
      within(dialog).queryByRole('button', { name: 'Buy for 2.5 QORT' })
    ).toBeNull();
  });

  it('takes exactly the price and the fee as enough', async () => {
    // In floating point, 0.28 + 0.01 is a little more than 0.29.
    mockFetchRoute('/names/cheap', {
      ...nameState('cheap'),
      salePrice: '0.28',
    });
    renderMarket({ url: '/market?name=cheap', balance: 0.29 });
    const buy = await screen.findByRole('button', {
      name: 'Buy for 0.28 QORT',
    });
    await waitFor(() => expect(buy).toBeEnabled());
    expect(screen.queryByText('Not enough QORT for this purchase')).toBeNull();
  });

  // 8.2 as another app may list it, and what Hub makes of 2.01.
  it.each(['8.2', '2.00999999'])(
    "says that today's Hub can't buy at %s",
    async (salePrice) => {
      mockFetchRoute('/names/cheap', { ...nameState('cheap'), salePrice });
      renderMarket({ url: '/market?name=cheap' });
      // A Hub that rounds can, so trying stays possible.
      const buy = await screen.findByRole('button', {
        name: `Buy for ${salePrice} QORT`,
      });
      await waitFor(() => expect(buy).toBeEnabled());
      expect(
        screen.getByText(
          `In Hub today, nobody can buy a name at exactly ${salePrice} QORT: it would be refused, and cost nothing`
        )
      ).toBeInTheDocument();
    }
  );

  it("won't buy while the primary name is for sale", async () => {
    renderMarket({
      listings: [...LISTINGS, { name: 'alice', owner: ME, salePrice: 1 }],
    });
    await userEvent.click(
      await screen.findByRole('button', { name: 'Buy: cheap' })
    );
    const dialog = screen.getByRole('dialog', { name: 'cheap' });
    expect(
      await within(dialog).findByText(
        "You can't buy a name while your primary name is for sale"
      )
    ).toBeInTheDocument();
    expect(
      within(dialog).getByRole('button', { name: 'Buy for 2.5 QORT' })
    ).toBeDisabled();
  });

  it("won't buy what the balance doesn't cover", async () => {
    renderMarket();
    await userEvent.click(
      await screen.findByRole('button', { name: 'Buy: pricey' })
    );
    const dialog = screen.getByRole('dialog', { name: 'pricey' });
    expect(
      await within(dialog).findByText('Not enough QORT for this purchase')
    ).toBeInTheDocument();
    expect(
      within(dialog).getByRole('button', { name: 'Buy for 500 QORT' })
    ).toBeDisabled();
    expect(qortalCalls).toEqual([]);
  });

  it('says when a name was sold meanwhile', async () => {
    mockFetchRoute('/names/cheap', {
      name: 'cheap',
      owner: 'QSomeoneE1sexxxxxxxxxxxxxxxxxxxxx',
      isForSale: false,
    });
    renderMarket();
    await userEvent.click(
      await screen.findByRole('button', { name: 'Buy: cheap' })
    );
    expect(
      await screen.findByText('It has changed hands since the list was loaded')
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Buy for/ })).toBeNull();
  });
});

describe('Selling', () => {
  it('takes your own listing off sale from its dialog', async () => {
    mockQortalRequest('CANCEL_SELL_NAME', {
      signature: 'sig',
      type: 'CANCEL_SELL_NAME',
      name: 'mine',
    });
    renderMarket();
    await userEvent.click(
      await screen.findByRole('button', { name: 'Manage: mine' })
    );
    const dialog = screen.getByRole('dialog', { name: 'mine' });
    expect(
      await within(dialog).findByText("You're selling it for 9 QORT")
    ).toBeInTheDocument();
    await userEvent.click(
      within(dialog).getByRole('button', { name: 'Cancel sell' })
    );
    await waitFor(() =>
      expect(qortalCallsFor('CANCEL_SELL_NAME')).toEqual([
        { action: 'CANCEL_SELL_NAME', nameForSale: 'mine' },
      ])
    );
  });

  it('sells one of your names with the same guards as My names', async () => {
    mockQortalRequest('SELL_NAME', { signature: 'sig', name: 'bob' });
    renderMarket({ names: ['alice', 'mine', 'bob'] });
    await userEvent.click(screen.getByRole('button', { name: 'Sell a name' }));
    const picker = screen.getByRole('dialog', { name: 'Sell a name' });
    // The primary name while others are owned, and a name already for sale.
    expect(
      within(picker).getByRole('button', { name: /alice/ })
    ).toHaveAttribute('aria-disabled', 'true');
    expect(
      within(picker).getByRole('button', { name: /mine/ })
    ).toHaveAttribute('aria-disabled', 'true');
    await userEvent.click(within(picker).getByRole('button', { name: /bob/ }));
    await userEvent.type(
      await screen.findByPlaceholderText('Choose selling price'),
      '4'
    );
    await userEvent.click(screen.getByRole('button', { name: 'Continue' }));
    await waitFor(() =>
      expect(qortalCallsFor('SELL_NAME')).toEqual([
        { action: 'SELL_NAME', nameForSale: 'bob', salePrice: 4 },
      ])
    );
  });
});

describe('Auctions', () => {
  const auctionRow = (now: number) => ({
    name: 'auctioned',
    service: 'DOCUMENT',
    identifier: 'q-store-nameauction',
    created: now - DAY,
    metadata: {
      title: 'Name auction',
      description: `nameauc:AUCxxxx1;s:${now - DAY};e:${now + 2 * DAY + 60_000};b:10;r:50;x:5;o:${SELLER}`,
    },
  });
  const bidRow = (
    name: string,
    amount: number,
    created: number,
    uid: string
  ) => ({
    name,
    service: 'DOCUMENT',
    identifier: `q-store-namebid-AUCxxxx1-${uid}`,
    created,
    metadata: { title: 'Bid', description: `bid:${amount};to:auctioned` },
  });

  beforeEach(() => {
    const now = Date.now();
    mockFetchRoute('/arbitrary/resources/search', (url) => {
      const identifier = url.searchParams.get('identifier') ?? '';
      if (identifier === 'q-store-nameauction') return [auctionRow(now)];
      if (identifier === 'q-store-namebid-AUCxxxx1-')
        return [
          bidRow('Ann', 12, now - 5 * 3_600_000, 'AAA111'),
          bidRow('Bob', 15.5, now - 3_600_000, 'BBB222'),
        ];
      return [];
    });
  });

  it("show an auction with its leading bid, and take a bid in Q-Shop's format", async () => {
    mockQortalRequest('PUBLISH_QDN_RESOURCE', { signature: 'published' });
    mockQortalRequest('OPEN_NEW_TAB', true);
    renderMarket();
    const card = await screen.findByRole('article', { name: 'auctioned' });
    expect(await within(card).findByText('15.5')).toBeInTheDocument();
    expect(
      within(card).getByText('Leading bid · Ends in 2 days')
    ).toBeInTheDocument();
    await userEvent.click(
      screen.getByRole('button', { name: /Auctions \(1\)/ })
    );
    expect(cardNames()).toEqual(['auctioned']);

    await userEvent.click(
      within(card).getByRole('button', { name: 'View auction: auctioned' })
    );
    const dialog = screen.getByRole('dialog', { name: 'auctioned' });
    const auction = within(dialog).getByRole('region', { name: 'Auction' });
    expect(await within(auction).findByText('Bob')).toBeInTheDocument();
    expect(within(auction).getByText('Not met yet')).toBeInTheDocument();
    // It isn't for sale at a price: it's bid on.
    expect(
      within(dialog).queryByRole('button', { name: /Buy for/ })
    ).toBeNull();
    const field = within(auction).getByRole('textbox', { name: 'Your bid' });
    expect(within(auction).getByText('At least 16 QORT')).toBeInTheDocument();
    expect(
      within(auction).getByText(/Your bid is published under alice/)
    ).toBeInTheDocument();

    await userEvent.type(field, '15.9');
    await userEvent.click(
      within(auction).getByRole('button', { name: 'Place bid' })
    );
    expect(
      await within(auction).findByText('Bid at least 16 QORT')
    ).toBeInTheDocument();
    expect(qortalCallsFor('PUBLISH_QDN_RESOURCE')).toHaveLength(0);

    await userEvent.clear(field);
    await userEvent.type(field, '20');
    await userEvent.click(
      within(auction).getByRole('button', { name: 'Place bid' })
    );
    expect(
      await within(auction).findByText('Bid placed: 20 QORT')
    ).toBeInTheDocument();
    const [bid] = qortalCallsFor('PUBLISH_QDN_RESOURCE');
    expect(bid).toMatchObject({
      name: 'alice',
      service: 'DOCUMENT',
      filename: 'bid.json',
      title: 'Bid',
      description: 'bid:20;to:auctioned',
    });
    expect(String(bid.identifier)).toMatch(
      /^q-store-namebid-AUCxxxx1-[A-Za-z0-9]{6}$/
    );
    // The bid leads here at once, before the search lists it.
    expect(await within(auction).findByText('You')).toBeInTheDocument();
    expect(await within(card).findByText('20')).toBeInTheDocument();

    await userEvent.click(
      within(auction).getByRole('button', { name: 'Open in Q-Shop' })
    );
    expect(qortalCallsFor('OPEN_NEW_TAB')).toEqual([
      {
        action: 'OPEN_NEW_TAB',
        qortalLink: 'qortal://APP/Q-Shop/names/auctioned',
      },
    ]);
  });

  it('start an auction from Sell a name, in its own format, shown at once', async () => {
    mockQortalRequest('PUBLISH_QDN_RESOURCE', { signature: 'published' });
    mockFetchRoute('/names/spare', {
      name: 'spare',
      owner: ME,
      isForSale: false,
    });
    renderMarket({ names: ['alice', 'mine', 'spare'] });
    await userEvent.click(screen.getByRole('button', { name: 'Sell a name' }));
    await userEvent.click(
      within(screen.getByRole('dialog', { name: 'Sell a name' })).getByRole(
        'button',
        { name: /spare/ }
      )
    );
    const sell = await screen.findByRole('dialog', { name: 'Selling name' });
    await userEvent.click(
      within(sell).getByRole('button', { name: 'Auction' })
    );
    // Nothing goes out while the terms are wrong.
    await userEvent.click(
      within(sell).getByRole('button', { name: 'Start the auction' })
    );
    expect(
      within(sell).getByText('Type a starting bid above 0')
    ).toBeInTheDocument();
    await userEvent.type(
      within(sell).getByRole('textbox', { name: /Starting bid/ }),
      '10'
    );
    await userEvent.type(
      within(sell).getByRole('textbox', { name: /Buy now/ }),
      '5'
    );
    expect(
      within(sell).getByText('The buy-now price must be above the starting bid')
    ).toBeInTheDocument();
    await userEvent.clear(
      within(sell).getByRole('textbox', { name: /Buy now/ })
    );
    await userEvent.click(
      within(sell).getByRole('button', { name: 'Start the auction' })
    );
    await waitFor(() =>
      expect(qortalCallsFor('PUBLISH_QDN_RESOURCE')).toHaveLength(1)
    );
    const [listing] = qortalCallsFor('PUBLISH_QDN_RESOURCE');
    expect(listing).toMatchObject({
      name: 'spare',
      service: 'DOCUMENT',
      identifier: 'q-store-nameauction',
      filename: 'auction.json',
      title: 'Name auction',
    });
    expect(String(listing.description)).toMatch(
      new RegExp(`^nameauc:[A-Za-z0-9]{8};s:\\d+;e:\\d+;b:10;x:5;o:${ME}$`)
    );
    const card = await screen.findByRole('article', { name: 'spare' });
    expect(
      await within(card).findByText('Starting bid · Ends in 7 days')
    ).toBeInTheDocument();
    // In an auction, it can't be put up for sale again meanwhile.
    await userEvent.click(screen.getByRole('button', { name: 'Sell a name' }));
    expect(
      within(screen.getByRole('dialog', { name: 'Sell a name' })).getByRole(
        'button',
        { name: /spare/ }
      )
    ).toHaveAttribute('aria-disabled', 'true');
  });

  it("drop an auction once the name isn't its seller's", async () => {
    mockFetchRoute('/names/auctioned', {
      name: 'auctioned',
      owner: 'QSomeoneE1sexxxxxxxxxxxxxxxxxxxxx',
      isForSale: false,
    });
    renderMarket();
    await waitFor(() =>
      expect(fetchCallsFor('/names/auctioned')).toHaveLength(1)
    );
    expect(screen.queryByRole('article', { name: 'auctioned' })).toBeNull();
  });

  it('drop the auction of a name you bought as soon as a block has it', async () => {
    const store = renderMarket();
    await screen.findByRole('article', { name: 'auctioned' });
    mockFetchRoute('/names/auctioned', {
      name: 'auctioned',
      owner: ME,
      isForSale: false,
    });
    act(() => {
      store.set(applyTxAtom, purchaseOf('auctioned'));
    });
    await waitFor(() =>
      expect(screen.queryByRole('article', { name: 'auctioned' })).toBeNull()
    );
  });
});
