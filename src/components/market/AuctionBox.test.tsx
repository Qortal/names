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
import { useGlobal } from 'qapp-core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import '../../i18n/i18n';
import { resetConfirmCaches } from '../../api/auctionConfirm';
import { resetAuctionSaleCaches } from '../../api/auctionSale';
import { resetAuctionCaches, type NameAuction } from '../../api/auctions';
import { resetNamesApiCaches } from '../../api/names';
import { resetPublishCaches } from '../../api/publishes';
import { HubThemeProvider } from '../../hub-theme';
import {
  balanceAtom,
  namesAtom,
  primaryNameAtom,
  trackTxAtom,
  type NameTransactions,
  type NameTx,
} from '../../state/global/names';
import { mockChain } from '../../test/chain';
import {
  GIVER,
  GIVER_KEY,
  REFERENCE,
  sign,
  signedSale,
  TAKER,
  TAKER_KEY,
  toBase64,
} from '../../test/giftFixtures';
import { makeGlobalMock } from '../../test/qappCoreMock';
import {
  fetchCallsFor,
  mockFetchRoute,
  mockQortalRequest,
  qortalCallsFor,
} from '../../test/setup';
import { TX_EXPIRY_MS } from '../../utils/sellNameTx';
import { themeConfig, THEME_STORAGE_KEY } from '../../theme/hubThemeConfig';
import { AuctionBox } from './AuctionBox';

vi.mock('qapp-core', () =>
  import('../../test/qappCoreMock').then((m) => m.qappCoreModuleMock())
);

const DAY = 86_400_000;
const HOUR = 3_600_000;
const NOW = Date.now();
const SEARCH = /^\/arbitrary\/resources\/search$/;

function auction(endsIn: number, buyNow?: number): NameAuction {
  return {
    name: 'spare',
    uid: 'AUCxxxx1',
    owner: GIVER,
    created: NOW - 3 * DAY,
    terms: {
      v: 1,
      start: NOW - 3 * DAY,
      end: NOW + endsIn,
      startingBid: 5,
      extendMinutes: 5,
      ...(buyNow !== undefined && { buyNow }),
    },
  };
}

let chain: ReturnType<typeof mockChain>;

/** A bid placed at `created`, that a block had at `block` (null: none has it). */
const bidRow = (
  bidder: string,
  amount: number,
  uid: string,
  created = NOW - 2 * DAY,
  block: number | null = created + 60_000
) => {
  const latestSignature = `${bidder}-${uid}`;
  chain.txs.set(latestSignature, {
    creatorAddress: `Q${bidder}`,
    ...(block !== null && { blockHeight: block }),
  });
  return {
    name: bidder,
    service: 'DOCUMENT',
    identifier: `q-store-namebid-AUCxxxx1-${uid}`,
    created,
    latestSignature,
    metadata: { title: 'Bid', description: `bid:${amount};to:spare` },
  };
};

/** Core and QDN as the auction's two sides see them. */
function node({
  bids = [] as
    | ReturnType<typeof bidRow>[]
    | (() => ReturnType<typeof bidRow>[] | Response),
  saleRows = [] as object[],
} = {}) {
  mockFetchRoute(SEARCH, (url) => {
    const identifier = url.searchParams.get('identifier') ?? '';
    if (identifier === 'q-store-namebid-AUCxxxx1-')
      return typeof bids === 'function' ? bids() : bids;
    if (identifier === 'q-store-namesale-AUCxxxx1') return saleRows;
    return [];
  });
  mockFetchRoute('/names/', (url) => {
    const name = decodeURIComponent(url.pathname.slice('/names/'.length));
    if (name === 'Taker') return { name, owner: TAKER };
    if (name === 'spare') return { name, owner: GIVER, isForSale: false };
    return { error: 401, message: 'name unknown' };
  });
  mockFetchRoute('/names/primary/', ({ pathname }) =>
    pathname.endsWith(TAKER) ? { name: 'Taker' } : { name: 'Giver' }
  );
  mockFetchRoute('/transactions/unconfirmed', []);
  mockFetchRoute('/transactions/unitfee', '1000000');
  mockFetchRoute(`/addresses/${TAKER}`, {
    address: TAKER,
    publicKey: TAKER_KEY,
  });
  mockFetchRoute(`/addresses/${GIVER}`, {
    address: GIVER,
    publicKey: GIVER_KEY,
    reference: REFERENCE,
  });
  mockFetchRoute('/addresses/balance/', '100');
}

function renderBox({
  account = GIVER,
  names = ['Giver', 'spare'],
  primary = 'Giver',
  /** The name picked in Hub's account menu. */
  chosen = undefined as string | undefined,
  mine = true,
  live = false,
  endsIn = undefined as number | undefined,
  buyNow = undefined as number | undefined,
  onSaleAt = null as number | null,
  purchase = null as NameTransactions | null,
} = {}) {
  vi.mocked(useGlobal).mockReturnValue(
    makeGlobalMock({
      address: account,
      name: chosen ?? primary,
      publicKey: account === GIVER ? GIVER_KEY : TAKER_KEY,
    }) as unknown as ReturnType<typeof useGlobal>
  );
  const store = createStore();
  store.set(
    namesAtom,
    names.map((name) => ({ name, owner: account }))
  );
  store.set(primaryNameAtom, primary);
  store.set(balanceAtom, { address: account, value: 100 });
  const props = {
    onBuy: vi.fn(async () => true),
    onList: vi.fn(async () => true),
    onEnded: vi.fn(),
  };
  render(
    <Provider store={store}>
      <HubThemeProvider storageKey={THEME_STORAGE_KEY} config={themeConfig}>
        <AuctionBox
          auction={auction(endsIn ?? (live ? DAY : -HOUR), buyNow)}
          mine={mine}
          nameState={{
            name: 'spare',
            owner: GIVER,
            forSale: onSaleAt !== null,
            price: onSaleAt,
          }}
          pending={purchase !== null}
          purchase={purchase}
          primaryForSale={false}
          {...props}
        />
      </HubThemeProvider>
    </Provider>
  );
  return {
    ...props,
    store,
    box: screen.getByRole('region', { name: 'Auction' }),
  };
}

beforeEach(() => {
  resetNamesApiCaches();
  resetAuctionCaches();
  resetAuctionSaleCaches();
  resetConfirmCaches();
  resetPublishCaches();
  chain = mockChain(NOW);
});

describe('a bid', () => {
  const asBidder = () => {
    node({ bids: [bidRow('Other', 5, 'AAA111')] });
    mockQortalRequest('PUBLISH_QDN_RESOURCE', { signature: 'published' });
    return renderBox({
      account: TAKER,
      names: ['Taker'],
      primary: 'Taker',
      mine: false,
      live: true,
    });
  };
  const bids = () =>
    qortalCallsFor('PUBLISH_QDN_RESOURCE').map((call) => call.description);

  it('is not placed at another amount than was typed', async () => {
    const { box } = asBidder();
    const user = userEvent.setup({ delay: null });
    const field = await within(box).findByRole('textbox', { name: 'Your bid' });
    await user.type(field, '1,000');
    expect(field).toHaveValue('1,000');
    expect(
      within(box).getByText('This can mean two amounts: type 1000 or 1')
    ).toBeInTheDocument();
    expect(
      within(box).getByRole('button', { name: 'Place bid' })
    ).toBeDisabled();
    await user.keyboard('{Enter}');
    expect(bids()).toEqual([]);
  });

  it('shows beside the button what will be bid, also when nothing is typed', async () => {
    const { box } = asBidder();
    const user = userEvent.setup({ delay: null });
    const field = await within(box).findByRole('textbox', { name: 'Your bid' });
    const place = within(box).getByRole('button', { name: 'Place bid' });
    // The least by the rules is 5.1, which Hub couldn't pay exactly.
    await waitFor(() =>
      expect(place).toHaveAccessibleDescription('Your bid: 5.11 QORT')
    );
    expect(within(box).getByText('At least 5.11 QORT')).toBeInTheDocument();
    await user.type(field, '5.1');
    expect(place).toBeDisabled();
    expect(within(box).getByText(/exactly 5\.1 QORT/)).toBeInTheDocument();
    await user.clear(field);
    await user.type(field, '1000');
    expect(place).toHaveAccessibleDescription('Your bid: 1,000 QORT');
    await user.click(place);
    await waitFor(() => expect(bids()).toEqual(['bid:1000;to:spare']));
  });

  it('goes out under the name chosen in Hub, as every Q-App does', async () => {
    node();
    mockQortalRequest('PUBLISH_QDN_RESOURCE', { signature: 'published' });
    const { box } = renderBox({
      account: TAKER,
      names: ['Taker', 'NightOwl'],
      primary: 'Taker',
      chosen: 'NightOwl',
      mine: false,
      live: true,
    });
    expect(
      await within(box).findByText(/Your bid is published under NightOwl/)
    ).toBeInTheDocument();
    const place = within(box).getByRole('button', { name: 'Place bid' });
    await waitFor(() => expect(place).toBeEnabled());
    await userEvent.click(place);
    await waitFor(() =>
      expect(
        qortalCallsFor('PUBLISH_QDN_RESOURCE').map((call) => call.name)
      ).toEqual(['NightOwl'])
    );
  });
});

it('tells the winner to buy it when Hub listed it a unit below the bid', async () => {
  node({ bids: [bidRow('Taker', 8.2, 'BBB222')] });
  const { box } = renderBox({
    account: TAKER,
    names: ['Taker'],
    primary: 'Taker',
    mine: false,
    // What Hub's SELL_NAME makes of 8.2.
    onSaleAt: 8.19999999,
  });
  expect(
    await within(box).findByText(/^You won\. .* has listed it at your bid/)
  ).toBeInTheDocument();
});

describe('the seller', () => {
  it('ends an auction that has no bids', async () => {
    node();
    mockQortalRequest('PUBLISH_QDN_RESOURCE', { signature: 'published' });
    const { box, onEnded } = renderBox({ live: true });
    await userEvent.click(
      await within(box).findByRole('button', { name: 'End auction' })
    );
    await waitFor(() => expect(onEnded).toHaveBeenCalled());
    expect(qortalCallsFor('PUBLISH_QDN_RESOURCE')[0]).toMatchObject({
      name: 'spare',
      identifier: 'q-store-nameauction',
      title: 'deleted',
      tags: ['deleted'],
    });
  });

  it("can't end one that has bids: it runs to its end", async () => {
    node({ bids: [bidRow('Taker', 12.5, 'AAA111')] });
    const { box } = renderBox({ live: true });
    expect(
      await within(box).findByText('It has bids, so it runs to its end')
    ).toBeInTheDocument();
    expect(
      within(box).queryByRole('button', { name: 'End auction' })
    ).toBeNull();
    // Nor bid on their own auction.
    expect(within(box).queryByRole('textbox')).toBeNull();
  });

  it('closes one that ended without bids', async () => {
    node();
    mockQortalRequest('PUBLISH_QDN_RESOURCE', { signature: 'published' });
    const { box, onEnded } = renderBox();
    expect(
      await within(box).findByText('It ended without bids')
    ).toBeInTheDocument();
    await userEvent.click(
      within(box).getByRole('button', { name: 'Close it' })
    );
    await waitFor(() => expect(onEnded).toHaveBeenCalled());
  });

  it('signs the sale over to the winner, privately, with a Q-Mail', async () => {
    node({ bids: [bidRow('Taker', 12.5, 'AAA111')] });
    mockQortalRequest('SIGN_TRANSACTION', (request) =>
      sign(String(request.unsignedBytes))
    );
    mockQortalRequest('PUBLISH_MULTIPLE_QDN_RESOURCES', true);
    const { box } = renderBox();
    expect(
      await within(box).findByText(/^Taker won at 12.5 QORT\. Sign the sale/)
    ).toBeInTheDocument();
    await userEvent.click(
      within(box).getByRole('button', { name: 'Sign the sale' })
    );
    expect(
      await within(box).findByText('Signed and sent to Taker, with a Q-Mail')
    ).toBeInTheDocument();
    expect(qortalCallsFor('SIGN_TRANSACTION')[0].process).toBe(false);
    const [publish] = qortalCallsFor('PUBLISH_MULTIPLE_QDN_RESOURCES');
    expect(publish).toMatchObject({
      encrypt: true,
      publicKeys: [GIVER_KEY, TAKER_KEY],
    });
    // It shows as signed at once, until when the winner can buy it.
    expect(
      await within(box).findByText(/^Signed for Taker at 12.5 QORT/)
    ).toBeInTheDocument();
  });

  it('or lists it publicly at the winning bid', async () => {
    node({ bids: [bidRow('Taker', 12.5, 'AAA111')] });
    const { box, onList } = renderBox();
    await userEvent.click(
      await within(box).findByRole('button', {
        name: 'List publicly at 12.5 QORT',
      })
    );
    expect(onList).toHaveBeenCalledWith('spare', 12.5);
  });

  it('is told that it was listed only once it was sent', async () => {
    node({ bids: [bidRow('Taker', 12.5, 'AAA111')] });
    const { box, onList, store } = renderBox();
    const sale = { type: 'SELL_NAME', signature: 'made-up', name: 'spare' };
    onList.mockImplementation(async () => {
      store.set(trackTxAtom, sale as NameTx, 'UNANSWERED');
      return true;
    });
    await userEvent.click(
      await within(box).findByRole('button', {
        name: 'List publicly at 12.5 QORT',
      })
    );
    expect(
      await within(box).findByText(/^Qortal didn't answer in time/)
    ).toBeInTheDocument();
    expect(within(box).queryByText(/^Sent\. Once the next block/)).toBeNull();
    act(() => store.set(trackTxAtom, sale as NameTx));
    expect(
      within(box).getByText(
        'Sent. Once the next block confirms it, Taker can buy it'
      )
    ).toBeInTheDocument();
    expect(within(box).queryByText(/^Qortal didn't answer in time/)).toBeNull();
  });

  it.each([
    // Hub lists 5.1 a unit lower, and that it can buy at; not so 5.02.
    [5.1, /exactly that price\. Listed publicly, it goes on sale/, true],
    [5.02, /exactly that price\. That's a bug in Hub/, false],
  ])(
    "signs no sale at %s QORT, which Hub can't buy at",
    async (amount, says, listed) => {
      node({ bids: [bidRow('Taker', amount, 'AAA111')] });
      const { box } = renderBox();
      expect(await within(box).findByText(says)).toHaveTextContent(
        `Taker won at ${amount} QORT`
      );
      expect(
        within(box).queryByRole('button', { name: 'Sign the sale' })
      ).toBeNull();
      expect(
        within(box).queryAllByRole('button', { name: /^List publicly/ })
      ).toHaveLength(listed ? 1 : 0);
    }
  );

  it("can't hand over the primary name while owning others", async () => {
    node({ bids: [bidRow('Taker', 12.5, 'AAA111')] });
    const { box } = renderBox({ names: ['spare', 'other'], primary: 'spare' });
    expect(
      await within(box).findByText(/can't sell your primary name/)
    ).toBeInTheDocument();
    expect(
      within(box).queryByRole('button', { name: 'Sign the sale' })
    ).toBeNull();
  });
});

describe("bids the node couldn't give", () => {
  const UNREAD = "Your node couldn't read the bids. Try again";
  const SETTLING =
    'The last bids are still being checked: the result is final about ten minutes after the end';
  const UNTOLD =
    "Your node can't tell the result yet: it is behind, or one of the bids hasn't reached it. Names keeps trying";
  const MINUTE = 60_000;
  const user = userEvent.setup({ delay: null });
  /** What the node has; null while it doesn't answer. */
  let rows: ReturnType<typeof bidRow>[] | null;
  const serve = () =>
    node({ bids: () => rows ?? new Response('busy', { status: 500 }) });
  const buttons = (box: HTMLElement) =>
    within(box)
      .getAllByRole('button')
      .map((button) => button.textContent);

  beforeEach(() => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    mockQortalRequest('PUBLISH_QDN_RESOURCE', { signature: 'published' });
    mockQortalRequest('SIGN_TRANSACTION', (request) =>
      sign(String(request.unsignedBytes))
    );
    serve();
  });
  afterEach(() => vi.useRealTimers());

  it.each([
    ['while it runs', true, 'It has bids, so it runs to its end'],
    ['once it ended', false, /^Taker won at 12\.5 QORT/],
  ])("aren't taken for none %s", async (_when, live, then) => {
    rows = null;
    const { box } = renderBox({ live });
    expect(await within(box).findByText(UNREAD)).toBeInTheDocument();
    expect(within(box).queryByText('It ended without bids')).toBeNull();
    // Neither "End auction" nor "Close it".
    expect(buttons(box)).toEqual(['Check again', 'Open in Q-Shop']);
    rows = [bidRow('Taker', 12.5, 'AAA111')];
    await user.click(within(box).getByRole('button', { name: 'Check again' }));
    expect(await within(box).findByText(then)).toBeInTheDocument();
    expect(within(box).queryByText(UNREAD)).toBeNull();
  });

  it('keep an auction from ending when one came in meanwhile', async () => {
    rows = [];
    const { box, onEnded } = renderBox({ live: true });
    const end = await within(box).findByRole('button', { name: 'End auction' });
    rows = [bidRow('Taker', 12.5, 'AAA111')];
    await user.click(end);
    expect(
      await within(box).findByText(
        "Someone bid meanwhile, so the auction wasn't ended"
      )
    ).toBeInTheDocument();
    expect(
      await within(box).findByText('It has bids, so it runs to its end')
    ).toBeInTheDocument();
    expect(qortalCallsFor('PUBLISH_QDN_RESOURCE')).toEqual([]);
    expect(onEnded).not.toHaveBeenCalled();
  });

  it.each(['Sign the sale', 'List publicly at 12.5 QORT'])(
    'send nothing for somebody who no longer wins: %s',
    async (button) => {
      rows = [bidRow('Taker', 12.5, 'AAA111')];
      const { box, onList } = renderBox();
      const go = await within(box).findByRole('button', { name: button });
      rows.push(bidRow('Other', 20, 'BBB222'));
      await user.click(go);
      expect(
        await within(box).findByText(
          'The winning bid has changed meanwhile, so nothing was sent'
        )
      ).toBeInTheDocument();
      expect(
        await within(box).findByText(/^Other won at 20 QORT/)
      ).toBeInTheDocument();
      expect(qortalCallsFor('SIGN_TRANSACTION')).toEqual([]);
      expect(onList).not.toHaveBeenCalled();
    }
  );

  it("name no winner while the node can't say whether one was in time", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true, now: NOW });
    // The higher one was placed as it ended, and waits for a block.
    rows = [
      bidRow('Taker', 12.5, 'AAA111'),
      bidRow('Other', 20, 'BBB222', NOW - 10 * MINUTE, null),
    ];
    chain.last = NOW - 5 * MINUTE;
    const { box } = renderBox({ endsIn: -9 * MINUTE });
    expect(await within(box).findByText(SETTLING)).toBeInTheDocument();
    expect(within(box).queryByText(/won at/)).toBeNull();
    // It moved the end by five minutes. Ten after that it should be in one.
    await act(() => vi.advanceTimersByTimeAsync(7 * MINUTE));
    expect(within(box).getByText(SETTLING)).toBeInTheDocument();
    await act(() => vi.advanceTimersByTimeAsync(MINUTE + 5_000));
    expect(within(box).getByText(UNTOLD)).toBeInTheDocument();
    expect(buttons(box)).toEqual(['Check again', 'Open in Q-Shop']);
    chain.last = NOW + 8 * MINUTE;
    await user.click(within(box).getByRole('button', { name: 'Check again' }));
    expect(
      await within(box).findByText(/^Taker won at 12\.5 QORT/)
    ).toBeInTheDocument();
  });

  it('take bids again when the one that had ended it was late', async () => {
    // At the buy-now price, dated yesterday, in a block an hour ago.
    rows = [
      bidRow('Taker', 12.5, 'AAA111'),
      bidRow('Mal', 60, 'MMM999', NOW - DAY, NOW - HOUR),
    ];
    const { box } = renderBox({ live: true, buyNow: 50 });
    expect(
      await within(box).findByText('It has bids, so it runs to its end')
    ).toBeInTheDocument();
    expect(within(box).getByText('Leading bid')).toBeInTheDocument();
    expect(within(box).getByText('Taker')).toBeInTheDocument();
  });

  it("send nothing for a bid under the winner's identifier by someone else", async () => {
    rows = [bidRow('Taker', 12.5, 'AAA111')];
    const { box } = renderBox();
    const go = await within(box).findByRole('button', {
      name: 'Sign the sale',
    });
    rows.push(bidRow('Other', 20, 'AAA111'));
    await user.click(go);
    expect(
      await within(box).findByText(/^Other won at 20 QORT/)
    ).toBeInTheDocument();
    expect(qortalCallsFor('SIGN_TRANSACTION')).toEqual([]);
  });

  it('name no winner from what was read before the end', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true, now: NOW });
    rows = [bidRow('Taker', 12.5, 'AAA111')];
    const { box } = renderBox({ endsIn: MINUTE });
    await within(box).findByText('It has bids, so it runs to its end');
    rows = null;
    chain.last = NOW + HOUR;
    await act(() => vi.advanceTimersByTimeAsync(6 * MINUTE));
    expect(within(box).queryByText(/won at/)).toBeNull();
    expect(within(box).getByText(SETTLING)).toBeInTheDocument();
    await act(() => vi.advanceTimersByTimeAsync(9 * MINUTE));
    expect(within(box).queryByText(/won at/)).toBeNull();
    expect(within(box).getByText(UNTOLD)).toBeInTheDocument();
    // The last bid, which nobody here has seen yet.
    rows = [
      bidRow('Taker', 12.5, 'AAA111'),
      bidRow('Other', 20, 'BBB222', NOW + MINUTE / 2),
    ];
    await act(() => vi.advanceTimersByTimeAsync(MINUTE / 2));
    expect(
      await within(box).findByText(/^Other won at 20 QORT/)
    ).toBeInTheDocument();
  });

  it("name no winner while the node hasn't the blocks up to the end", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true, now: NOW });
    // It ended an hour ago; the node is two hours behind.
    rows = [bidRow('Taker', 12.5, 'AAA111')];
    chain.last = NOW - 2 * HOUR;
    const { box } = renderBox();
    expect(await within(box).findByText(UNTOLD)).toBeInTheDocument();
    expect(within(box).queryByText(/won at/)).toBeNull();
    // It catches up, with a higher bid in one of the blocks.
    rows.push(bidRow('Other', 20, 'BBB222', NOW - 1.5 * HOUR));
    chain.last = NOW;
    await act(() => vi.advanceTimersByTimeAsync(MINUTE / 2));
    expect(
      await within(box).findByText(/^Other won at 20 QORT/)
    ).toBeInTheDocument();
  });

  it("don't close an auction without any while the node is behind", async () => {
    rows = [];
    chain.last = NOW - 2 * HOUR;
    const { box } = renderBox();
    expect(await within(box).findByText(UNTOLD)).toBeInTheDocument();
    expect(buttons(box)).toEqual(['Check again', 'Open in Q-Shop']);
  });
});

describe('the winner', () => {
  const winner = {
    account: TAKER,
    names: ['Taker'],
    primary: 'Taker',
    mine: false,
  };

  it('waits for the seller to sign the sale', async () => {
    node({ bids: [bidRow('Taker', 12.5, 'AAA111')] });
    const { box } = renderBox(winner);
    expect(
      await within(box).findByText(
        'You won at 12.5 QORT. Waiting for Giver to sign the sale over to you; then buy it here'
      )
    ).toBeInTheDocument();
  });

  /** The seller has signed the sale at the winning bid. */
  function signedAtBid(amount: number) {
    const signedAt = Date.now() - 60_000;
    const until = signedAt + TX_EXPIRY_MS - 10 * 60_000;
    const doc = {
      v: 1,
      name: 'spare',
      auction: 'AUCxxxx1',
      amount,
      buyer: 'Taker',
      buyerAddress: TAKER,
      seller: GIVER,
      sale: signedSale('spare', amount, signedAt),
      until,
      created: signedAt,
    };
    node({
      bids: [bidRow('Taker', amount, 'AAA111')],
      saleRows: [
        {
          name: 'spare',
          identifier: 'q-store-namesale-AUCxxxx1',
          metadata: {
            title: 'Name sale',
            description: `namesale:AUCxxxx1;to:Taker;b:${amount};u:${until}`,
          },
        },
      ],
    });
    mockQortalRequest('FETCH_QDN_RESOURCE', 'encrypted');
    mockQortalRequest('DECRYPT_DATA', toBase64(doc));
    return doc;
  }

  it('buys what the seller listed, and only once', async () => {
    node({ bids: [bidRow('Taker', 12.5, 'AAA111')] });
    const listed = /^You won\. Giver has listed it at your bid: buy it below/;
    const { box } = renderBox({ ...winner, onSaleAt: 12.5 });
    expect(await within(box).findByText(listed)).toBeInTheDocument();
    cleanup();
    // The Buy box below says that the purchase waits.
    const again = renderBox({
      ...winner,
      onSaleAt: 12.5,
      purchase: { type: 'BUY_NAME', name: 'spare' } as NameTransactions,
    });
    expect(await within(again.box).findByText('Winner')).toBeInTheDocument();
    expect(within(again.box).queryByText(listed)).toBeNull();
  });

  it("puts nothing on sale at a price that Hub can't buy at", async () => {
    signedAtBid(5.1);
    const { box, onBuy } = renderBox(winner);
    await userEvent.click(
      await within(box).findByRole('button', { name: 'Buy for 5.1 QORT' })
    );
    expect(
      await within(box).findByText(
        'In Hub today, nobody can buy a name at exactly 5.1 QORT, so nothing was bought'
      )
    ).toBeInTheDocument();
    expect(fetchCallsFor('/transactions/process')).toEqual([]);
    expect(onBuy).not.toHaveBeenCalled();
  });

  it("puts the seller's signed sale on sale, then buys it", async () => {
    const doc = signedAtBid(12.5);
    let sent = '';
    mockFetchRoute('/names/spare', () =>
      sent
        ? { name: 'spare', owner: GIVER, isForSale: true, salePrice: 12.5 }
        : { name: 'spare', owner: GIVER, isForSale: false }
    );
    mockFetchRoute('/transactions/process', (_url, init) => {
      sent = String(init?.body);
      return 'true';
    });
    const { box, onBuy } = renderBox(winner);
    expect(
      await within(box).findByText(
        /^You won\. Giver has signed the sale over to you/
      )
    ).toBeInTheDocument();
    await userEvent.click(
      within(box).getByRole('button', { name: 'Buy for 12.5 QORT' })
    );
    await waitFor(() => expect(onBuy).toHaveBeenCalledWith('spare'));
    expect(sent).toBe(doc.sale);
    expect(fetchCallsFor('/transactions/process')).toHaveLength(1);
  });

  it('a winning bid the chain confirmed late is left out, and the next one wins', async () => {
    node({
      bids: [
        bidRow('Taker', 12.5, 'AAA111'),
        // Dated two days ago, in a block an hour ago.
        bidRow('Mal', 20, 'MMM999', NOW - 2 * DAY, NOW - HOUR),
      ],
    });
    const { box } = renderBox({
      account: 'QSomeoneE1se',
      names: ['Other'],
      primary: 'Other',
      mine: false,
    });
    expect(
      await within(box).findByText('Won by Taker at 12.5 QORT')
    ).toBeInTheDocument();
    expect(within(box).getByText('Winning bid')).toBeInTheDocument();
    expect(within(box).getByText('Winner')).toBeInTheDocument();
  });
});
