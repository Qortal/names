import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createStore, Provider } from 'jotai';
import { useGlobal } from 'qapp-core';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import '../../i18n/i18n';
import { resetGiftCaches, type Gift, type GiftStatus } from '../../api/gifts';
import { primaryNameOf, resetNamesApiCaches } from '../../api/names';
import type { GiftView } from '../../hooks/useGifts';
import {
  applyTxAtom,
  balanceAtom,
  pendingTxsAtom,
  trackTxAtom,
  untrackTxAtom,
  type NameTransactions,
  type NameTx,
  type PendingTxsState,
} from '../../state/global/names';
import {
  fromBase64,
  GIVER,
  GIVER_KEY,
  makeGift,
  mockSales,
  OTHER,
  REFERENCE,
  sign,
  TAKER,
  TAKER_KEY,
} from '../../test/giftFixtures';
import { makeGlobalMock } from '../../test/qappCoreMock';
import {
  fetchCallsFor,
  mockFetchRoute,
  mockQortalRequest,
  qortalCalls,
  qortalCallsFor,
} from '../../test/setup';
import { base58Decode } from '../../utils/base58';
import { decodeSellName } from '../../utils/sellNameTx';
import { AcceptGiftDialog } from './AcceptGiftDialog';
import { GiftsCard } from './GiftsCard';
import { GiveNameDialog } from './GiveNameDialog';

vi.mock('qapp-core', () =>
  import('../../test/qappCoreMock').then((m) => m.qappCoreModuleMock())
);

/** An account that has received QORT but never sent a transaction. */
const FRESH = 'QFreshAccountxxxxxxxxxxxxxxxxxxxxx';

let signedIn: string;
function signIn(address: string, publicKey: string, name: string) {
  signedIn = address;
  vi.mocked(useGlobal).mockReturnValue(
    makeGlobalMock({ address, name, publicKey }) as unknown as ReturnType<
      typeof useGlobal
    >
  );
}

let balance: number;
function setBalance(value: number) {
  balance = value;
}

/** The node's answers for the gift's name, the accounts and their keys. */
function mockNode(spare: () => object = () => notForSale) {
  mockFetchRoute('/names', (url) => {
    const name = decodeURIComponent(url.pathname.slice('/names/'.length));
    if (name === 'spare') return spare();
    if (name === 'Taker') return { name, owner: TAKER, isForSale: false };
    if (name === 'Fresh') return { name, owner: FRESH, isForSale: false };
    return { error: 401, message: 'name unknown' };
  });
  mockFetchRoute('/names/primary', (url) => {
    if (url.pathname.endsWith(GIVER)) return { name: 'Giver' };
    if (url.pathname.endsWith(TAKER)) return { name: 'Taker' };
    return {};
  });
  mockFetchRoute('/addresses', (url) => {
    const address = url.pathname.slice('/addresses/'.length);
    if (address === GIVER)
      return { address, reference: REFERENCE, publicKey: GIVER_KEY };
    if (address === TAKER)
      return { address, reference: REFERENCE, publicKey: TAKER_KEY };
    if (address === FRESH) return { address, reference: null };
    return { error: 124, message: 'address unknown' };
  });
  mockFetchRoute('/addresses/balance', (url) =>
    url.pathname.endsWith(GIVER) ? '1' : '10'
  );
  mockFetchRoute('/transactions/unitfee', '1000000');
  mockFetchRoute('/transactions/unconfirmed', []);
  mockSales(false);
  mockFetchRoute('/arbitrary/resources/search', []);
  mockFetchRoute('/arbitrary/resources/searchsimple', []);
}

const notForSale = { name: 'spare', owner: GIVER, isForSale: false };
const onSale = {
  name: 'spare',
  owner: GIVER,
  isForSale: true,
  salePrice: '2.5',
};

const view = (
  gift: Gift,
  status: GiftStatus,
  extra: Partial<GiftView> = {}
): GiftView => ({ gift, status, payback: null, ...extra });

/** A gift of `name` from Giver to Friend, made by the signed-in giver. */
function outgoing(name: string, amount: number): Gift {
  return makeGift(name, amount, {
    transferee: { address: OTHER, name: 'Friend', publicKey: TAKER_KEY },
  });
}

/** The buttons wait for the purchase fee before they can be pressed. */
async function clickWhenEnabled(
  user: ReturnType<typeof userEvent.setup>,
  button: HTMLElement
) {
  await waitFor(() => expect(button).toBeEnabled());
  await user.click(button);
}

function withStore(ui: ReactNode, pending: PendingTxsState = {}) {
  const store = createStore();
  store.set(pendingTxsAtom, pending);
  store.set(balanceAtom, { address: signedIn, value: balance });
  render(<Provider store={store}>{ui}</Provider>);
  return store;
}

beforeEach(() => {
  resetGiftCaches();
  resetNamesApiCaches();
  setBalance(100);
});

describe('Giving a name', () => {
  beforeEach(() => {
    signIn(GIVER, GIVER_KEY, 'Giver');
    mockNode();
  });

  function renderGive(primaryName = 'Giver') {
    const onSent = vi.fn();
    withStore(
      <GiveNameDialog
        name="spare"
        primaryName={primaryName}
        onClose={() => {}}
        onSent={onSent}
      />
    );
    return onSent;
  }

  const toField = () => screen.getByRole('textbox', { name: 'Give it to' });
  // The lookup waits half a second after typing, then asks the node: more
  // than findBy's default second on a busy machine.
  const lookedUp = (text: string | RegExp) =>
    screen.findByText(text, undefined, { timeout: 4000 });
  const priceField = () => screen.getByRole('textbox', { name: 'Price' });
  const send = () => screen.getByRole('button', { name: 'Sign and send' });

  it('looks up who it goes to, and only goes on for an account it can encrypt for', async () => {
    renderGive();
    const user = userEvent.setup({ delay: null });
    expect(
      screen.getByRole('dialog', { name: 'Give spare' })
    ).toBeInTheDocument();
    expect(
      screen.getByText(/is on open sale at this price for about a minute/)
    ).toBeInTheDocument();
    // That's for an account's only name.
    expect(screen.queryByText(/another name before they accept/)).toBeNull();
    await user.type(priceField(), '2.5');

    await user.type(toField(), 'Nobody');
    expect(
      await lookedUp('No account has that name or address')
    ).toBeInTheDocument();
    expect(send()).toBeDisabled();

    await user.clear(toField());
    await user.click(toField());
    await user.paste(GIVER);
    expect(await lookedUp("That's your own account")).toBeInTheDocument();
    expect(send()).toBeDisabled();

    await user.clear(toField());
    await user.type(toField(), 'Fresh');
    expect(
      await lookedUp(/this account hasn't made a transaction yet/i)
    ).toBeInTheDocument();
    expect(send()).toBeDisabled();

    await user.clear(toField());
    await user.type(toField(), 'Taker');
    expect(await lookedUp(`Taker · QRecipi…xxxxxx`)).toBeInTheDocument();
    expect(send()).toBeEnabled();
  }, 20_000);

  it('takes a price above 0 with at most 8 decimals', async () => {
    renderGive();
    const user = userEvent.setup({ delay: null });
    await user.type(toField(), 'Taker');
    await lookedUp(`Taker · QRecipi…xxxxxx`);
    const invalid =
      'A price above 0 and up to 1,000,000 QORT, with at most 8 decimals';

    await user.type(priceField(), '0');
    expect(screen.getByText(invalid)).toBeInTheDocument();
    expect(send()).toBeDisabled();
    await user.clear(priceField());
    await user.type(priceField(), '1.123456789');
    expect(screen.getByText(invalid)).toBeInTheDocument();
    expect(send()).toBeDisabled();
    await user.clear(priceField());
    await user.type(priceField(), '1,5');
    expect(screen.queryByText(invalid)).toBeNull();
    expect(send()).toBeEnabled();
    expect(send()).toHaveAccessibleDescription('Price: 1.5 QORT');
  });

  it('takes no price they could not buy it at', async () => {
    renderGive();
    const user = userEvent.setup({ delay: null });
    await user.type(toField(), 'Taker');
    await lookedUp(`Taker · QRecipi…xxxxxx`);
    await user.type(priceField(), '8.2');
    expect(
      screen.getByText(/nobody can buy a name at exactly 8\.2 QORT/)
    ).toBeInTheDocument();
    expect(send()).toBeDisabled();
  });

  it('asks what "1,000" means instead of offering it for 1 QORT', async () => {
    renderGive();
    const user = userEvent.setup({ delay: null });
    await user.type(toField(), 'Taker');
    await lookedUp(`Taker · QRecipi…xxxxxx`);
    await user.type(priceField(), '1,000');
    expect(priceField()).toHaveValue('1,000');
    expect(
      screen.getByText('This can mean two amounts: type 1000 or 1')
    ).toBeInTheDocument();
    expect(send()).toBeDisabled();
  });

  it('signs the sale, then publishes it encrypted for both under the primary name', async () => {
    const onSent = renderGive();
    const user = userEvent.setup({ delay: null });
    mockQortalRequest('SIGN_TRANSACTION', (request) =>
      sign(String(request.unsignedBytes))
    );
    mockQortalRequest('PUBLISH_QDN_RESOURCE', { signature: 'published' });
    await user.type(toField(), 'Taker');
    await lookedUp(`Taker · QRecipi…xxxxxx`);
    await user.type(priceField(), '2.5');
    expect(
      screen.getByText(
        'Fees: 0.01 QORT to publish it now, 0.01 QORT for the sale when they accept'
      )
    ).toBeInTheDocument();
    await user.click(send());

    expect(
      await screen.findByText(
        /^Offered to Taker until .+\. They can accept it in Names or in Q-Assets$/
      )
    ).toBeInTheDocument();
    expect(onSent).toHaveBeenCalledOnce();
    expect(qortalCalls.map((call) => call.action)).toEqual([
      'SIGN_TRANSACTION',
      'PUBLISH_QDN_RESOURCE',
    ]);

    const [signRequest] = qortalCallsFor('SIGN_TRANSACTION');
    expect(signRequest.process).toBe(false);
    const tx = decodeSellName(
      base58Decode(String(signRequest.unsignedBytes))!
    )!;
    expect(tx.name).toBe('spare');
    expect(tx.amount).toBe(250_000_000n);
    expect(tx.ownerPublicKey).toEqual(base58Decode(GIVER_KEY));

    const [publish] = qortalCallsFor('PUBLISH_QDN_RESOURCE');
    expect(publish).toMatchObject({
      name: 'Giver',
      service: 'DOCUMENT_PRIVATE',
      encrypt: true,
      publicKeys: [TAKER_KEY, GIVER_KEY],
    });
    expect(publish.identifier).toMatch(
      /^nba-transfer-qgixxxx-qrexxxx-\d{8}-[a-z0-9]{6}$/
    );
    const pkg = fromBase64(String(publish.data64));
    expect(pkg).toMatchObject({
      transferName: 'spare',
      amount: 2.5,
      transferor: { address: GIVER, name: 'Giver', publicKey: GIVER_KEY },
      transferee: { address: TAKER, name: 'Taker', publicKey: TAKER_KEY },
    });
  });

  it("publishes the account's only name under that name, and says to get no other", async () => {
    const onSent = renderGive('spare');
    const user = userEvent.setup({ delay: null });
    mockQortalRequest('SIGN_TRANSACTION', (request) =>
      sign(String(request.unsignedBytes))
    );
    mockQortalRequest('PUBLISH_QDN_RESOURCE', { signature: 'published' });
    expect(
      screen.getByText(
        "Don't register or buy another name before they accept: Qortal would then refuse to sell spare"
      )
    ).toBeInTheDocument();
    await user.type(toField(), 'Taker');
    await lookedUp(`Taker · QRecipi…xxxxxx`);
    await user.type(priceField(), '2.5');
    await user.click(send());

    expect(
      await screen.findByText(/^Offered to Taker until /)
    ).toBeInTheDocument();
    expect(onSent).toHaveBeenCalledOnce();
    const [publish] = qortalCallsFor('PUBLISH_QDN_RESOURCE');
    expect(publish).toMatchObject({
      name: 'spare',
      service: 'DOCUMENT_PRIVATE',
      encrypt: true,
      publicKeys: [TAKER_KEY, GIVER_KEY],
    });
    expect(fromBase64(String(publish.data64))).toMatchObject({
      transferName: 'spare',
      transferor: { address: GIVER, name: 'spare', publicKey: GIVER_KEY },
    });
  });

  it('says nothing was sent when Hub declines the signature', async () => {
    const onSent = renderGive();
    const user = userEvent.setup({ delay: null });
    mockQortalRequest('SIGN_TRANSACTION', () => {
      throw new Error('User declined request');
    });
    await user.type(toField(), 'Taker');
    await lookedUp(`Taker · QRecipi…xxxxxx`);
    await user.type(priceField(), '2.5');
    await user.click(send());

    expect(
      await screen.findByText(
        'Nothing was signed or sent (User declined request)'
      )
    ).toBeInTheDocument();
    expect(qortalCallsFor('PUBLISH_QDN_RESOURCE')).toHaveLength(0);
    expect(onSent).not.toHaveBeenCalled();
    expect(send()).toBeEnabled();
  });

  it("won't start without the QORT for both fees", async () => {
    setBalance(0.015);
    renderGive();
    const user = userEvent.setup({ delay: null });
    await user.type(toField(), 'Taker');
    await lookedUp(`Taker · QRecipi…xxxxxx`);
    await user.type(priceField(), '2.5');
    expect(
      screen.getByText('You need 0.02 QORT for the fees')
    ).toBeInTheDocument();
    expect(send()).toBeDisabled();
  });
});

describe('The gifts card', () => {
  beforeEach(() => mockNode());

  it('shows where each gift stands, both ways', async () => {
    signIn(GIVER, GIVER_KEY, 'Giver');
    const incoming = makeGift('spare', 2.5);
    withStore(
      <GiftsCard
        incoming={[view(incoming, 'open')]}
        outgoing={[
          view(outgoing('extra', 1), 'open'),
          view(outgoing('late', 1), 'expired'),
          view(outgoing('sold', 3), 'taken'),
        ]}
        primaryForSale={false}
        onChanged={() => {}}
      />
    );
    expect(
      screen.getByRole('heading', { name: 'Name gifts' })
    ).toBeInTheDocument();
    const offered = screen.getByRole('list', { name: 'Offered to you' });
    expect(
      await within(offered).findByText('spare · from Giver')
    ).toBeInTheDocument();
    expect(
      within(offered).getByText(/^2\.5 QORT · until .+/)
    ).toBeInTheDocument();
    expect(
      within(offered).getByRole('button', { name: 'Accept: spare' })
    ).toBeEnabled();

    const mine = screen.getByRole('list', { name: 'You offered' });
    expect(within(mine).getByText('extra · to Friend')).toBeInTheDocument();
    expect(
      within(mine).getByText(/^Waiting for them · 1 QORT · until .+/)
    ).toBeInTheDocument();
    expect(within(mine).getByText('Not accepted in time')).toBeInTheDocument();
    expect(
      within(mine).getByText('Someone else holds it now')
    ).toBeInTheDocument();
    expect(within(mine).queryByRole('button')).toBeNull();
  });

  it('shows nothing when there are no gifts', () => {
    withStore(
      <GiftsCard
        incoming={[]}
        outgoing={[]}
        primaryForSale={false}
        onChanged={() => {}}
      />
    );
    expect(screen.queryByRole('heading', { name: 'Name gifts' })).toBeNull();
  });

  it('keeps an offer’s dialog open as the gift settles and leaves the card', async () => {
    signIn(TAKER, TAKER_KEY, 'Taker');
    const gift = makeGift('spare', 2.5, { createdAt: Date.now() });
    const store = createStore();
    store.set(pendingTxsAtom, {});
    const card = (props: {
      incoming: GiftView[];
      pastIncoming?: GiftView[];
    }) => (
      <Provider store={store}>
        <GiftsCard
          outgoing={[]}
          primaryForSale={false}
          onChanged={() => {}}
          {...props}
        />
      </Provider>
    );
    const { rerender } = render(card({ incoming: [view(gift, 'listed')] }));
    await userEvent.click(screen.getByRole('button', { name: 'Buy: spare' }));
    expect(screen.getByRole('dialog')).toBeInTheDocument();

    // Bought: the gift is settled, so it is the history's, not the card's.
    rerender(card({ incoming: [], pastIncoming: [view(gift, 'given')] }));
    expect(screen.queryByRole('heading', { name: 'Name gifts' })).toBeNull();
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(screen.getByText('The name is yours now')).toBeInTheDocument();
  });

  it('opens the offer that was pressed, whatever identifier others carry', async () => {
    signIn(TAKER, TAKER_KEY, 'Taker');
    const spare = makeGift('spare', 2.5, { createdAt: Date.now() });
    const bait = makeGift('bait', 50, {
      createdAt: Date.now(),
      packageIdentifier: spare.pkg.packageIdentifier,
      transferor: { address: OTHER, name: 'Mallory' },
    });
    bait.row = { ...bait.row, name: 'Mallory' };
    withStore(
      <GiftsCard
        incoming={[view(bait, 'open'), view(spare, 'open')]}
        outgoing={[]}
        primaryForSale={false}
        onChanged={() => {}}
      />
    );
    await userEvent.click(
      screen.getByRole('button', { name: 'Accept: spare' })
    );
    expect(screen.getByRole('dialog', { name: 'spare' })).toBeInTheDocument();
  });

  it('says where the price of each gift stands', () => {
    signIn(GIVER, GIVER_KEY, 'Giver');
    withStore(
      <GiftsCard
        incoming={[]}
        outgoing={[
          view(outgoing('first', 2.5), 'given', { payback: 'none' }),
          view(outgoing('second', 2), 'taken', { payback: 'due' }),
          view(outgoing('third', 1), 'given', { payback: 'sent' }),
          view(outgoing('fourth', 1), 'given', { payback: 'unknown' }),
        ]}
        primaryForSale={false}
        onChanged={() => {}}
      />
    );
    expect(screen.getByText('Theirs now')).toBeInTheDocument();
    // Whoever has the name now, they paid for it.
    expect(
      screen.getByText('Accepted: they paid you 2 QORT')
    ).toBeInTheDocument();
    expect(
      screen.getByText('Accepted: you sent the 1 QORT back')
    ).toBeInTheDocument();
    expect(
      screen.getByText("Couldn't check the payments for it")
    ).toBeInTheDocument();
    expect(
      screen.getAllByRole('button').map((button) => button.textContent)
    ).toEqual(['Send 2 QORT back', 'Check again']);
  });
});

describe('Accepting a gift', () => {
  beforeEach(() => signIn(TAKER, TAKER_KEY, 'Taker'));

  /** A gift made just now, so it is still in time. */
  const fresh = () => makeGift('spare', 2.5, { createdAt: Date.now() });

  function renderCard(gift: Gift, status: GiftStatus, primaryForSale = false) {
    const onChanged = vi.fn();
    const store = withStore(
      <GiftsCard
        incoming={[view(gift, status)]}
        outgoing={[]}
        primaryForSale={primaryForSale}
        onChanged={onChanged}
      />
    );
    return { onChanged, store };
  }

  it("sends the giver's signed sale, then buys the name at its price", async () => {
    let listed = false;
    mockNode(() => (listed ? onSale : notForSale));
    let body: unknown = null;
    let headers: unknown = null;
    mockFetchRoute('/transactions/process', (_url, init) => {
      body = init?.body;
      headers = init?.headers;
      listed = true;
      return 'true';
    });
    mockQortalRequest('BUY_NAME', {
      signature: 'buy-sig',
      name: 'spare',
      creatorAddress: TAKER,
    });
    const gift = fresh();
    const { onChanged } = renderCard(gift, 'open');
    const user = userEvent.setup();

    await user.click(screen.getByRole('button', { name: 'Accept: spare' }));
    const dialog = screen.getByRole('dialog', { name: 'spare' });
    expect(within(dialog).getByText('How you get it')).toBeInTheDocument();
    expect(within(dialog).getByText('2.5 QORT')).toBeInTheDocument();
    expect(await within(dialog).findByText('2.51 QORT')).toBeInTheDocument();
    expect(
      within(dialog).getByText(/is on open sale at 2\.5 QORT/)
    ).toBeInTheDocument();
    await clickWhenEnabled(
      user,
      within(dialog).getByRole('button', { name: 'Accept for 2.5 QORT' })
    );

    expect(
      await within(dialog).findByText(
        "Purchase sent. spare is yours once it's in a block, and Giver can then send you the price back"
      )
    ).toBeInTheDocument();
    expect(body).toBe(gift.pkg.sellerSignedTransaction);
    expect(headers).toMatchObject({ 'X-API-VERSION': '2' });
    expect(qortalCallsFor('BUY_NAME')).toEqual([
      { action: 'BUY_NAME', nameForSale: 'spare' },
    ]);
    expect(onChanged).toHaveBeenCalled();

    // Until the purchase is in a block, the name can't be bought again.
    await user.click(within(dialog).getByRole('button', { name: 'Close' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(
      screen.getByRole('button', { name: 'Accept: spare' })
    ).toBeDisabled();
  });

  describe('while it is under way', () => {
    beforeEach(() => vi.useFakeTimers({ shouldAdvanceTime: true }));
    afterEach(() => vi.useRealTimers());

    let listed: boolean;
    beforeEach(() => {
      listed = false;
      mockNode(() => (listed ? onSale : notForSale));
      mockFetchRoute('/transactions/process', 'true');
      mockQortalRequest('BUY_NAME', {
        signature: 'buy-sig',
        name: 'spare',
        creatorAddress: TAKER,
      });
    });

    /** Accepts the offer; what the card is given afterwards can be changed. */
    async function accept(gift: Gift) {
      const store = createStore();
      store.set(balanceAtom, { address: signedIn, value: balance });
      const card = (props: {
        incoming: GiftView[];
        pastIncoming?: GiftView[];
      }) => (
        <Provider store={store}>
          <GiftsCard
            outgoing={[]}
            primaryForSale={false}
            onChanged={() => {}}
            {...props}
          />
        </Provider>
      );
      const { rerender } = render(card({ incoming: [view(gift, 'open')] }));
      const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
      await user.click(screen.getByRole('button', { name: 'Accept: spare' }));
      await clickWhenEnabled(
        user,
        screen.getByRole('button', { name: 'Accept for 2.5 QORT' })
      );
      return {
        stop: () =>
          user.click(screen.getByRole('button', { name: 'Stop waiting' })),
        show: (props: Parameters<typeof card>[0]) => rerender(card(props)),
      };
    }
    const waitForBlock = async () => {
      listed = true;
      await act(() => vi.advanceTimersByTimeAsync(10_000));
    };

    it('sends nothing once it is stopped during the checks', async () => {
      let tell: (state: object) => void = () => {};
      const state = new Promise<object>((resolve) => (tell = resolve));
      mockNode(() => state);
      const { stop } = await accept(fresh());
      await stop();
      expect(screen.queryByRole('dialog')).toBeNull();
      tell(notForSale);
      await act(() => vi.advanceTimersByTimeAsync(10_000));
      expect(fetchCallsFor(`/addresses/balance/${GIVER}`)).toHaveLength(1);
      expect(fetchCallsFor('/transactions/process')).toEqual([]);
    });

    it("doesn't ask for the purchase once the waiting is stopped", async () => {
      const { stop } = await accept(fresh());
      await screen.findByText('Waiting for the sale to be in a block…');
      await stop();
      await waitForBlock();
      expect(qortalCallsFor('BUY_NAME')).toEqual([]);
    });

    it.each([
      ['runs out', (gift: Gift) => [view(gift, 'expired')]],
      ["isn't found", () => []],
    ])('goes on when the offer %s in the list', async (_, past) => {
      const gift = fresh();
      const { show } = await accept(gift);
      await screen.findByText('Waiting for the sale to be in a block…');
      show({ incoming: [], pastIncoming: past(gift) });
      expect(
        screen.getByText('Waiting for the sale to be in a block…')
      ).toBeInTheDocument();
      await waitForBlock();
      expect(qortalCallsFor('BUY_NAME')).toHaveLength(1);
      expect(screen.getByText(/^Purchase sent/)).toBeInTheDocument();
    });
  });

  it("stops before putting it on sale when the giver can't pay the sale's fee", async () => {
    mockNode();
    mockFetchRoute('/addresses/balance', (url) =>
      url.pathname.endsWith(GIVER) ? '0.001' : '10'
    );
    renderCard(fresh(), 'open');
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Accept: spare' }));
    await clickWhenEnabled(
      user,
      screen.getByRole('button', { name: 'Accept for 2.5 QORT' })
    );
    expect(
      await screen.findByText(
        "The owner doesn't have the QORT for the sale's fee right now. Try again later"
      )
    ).toBeInTheDocument();
    expect(fetchCallsFor('/transactions/process')).toHaveLength(0);
    expect(qortalCallsFor('BUY_NAME')).toHaveLength(0);
  });

  describe("when it is the giver's only name", () => {
    let givers: string[];
    beforeEach(() => {
      givers = ['spare'];
      mockNode();
      mockFetchRoute(`/names/primary/${GIVER}`, { name: 'spare' });
      mockFetchRoute(`/names/address/${GIVER}`, () =>
        givers.map((name) => ({ name, owner: GIVER }))
      );
      mockFetchRoute('/transactions/process', 'true');
    });

    it('shows the giver by address, not by the name they give', async () => {
      renderCard(fresh(), 'open');
      // Their name has been read, so it could show.
      await act(async () => {
        await primaryNameOf(GIVER);
      });
      expect(screen.getByText(/spare · from/)).toHaveTextContent(
        /^spare · from QGiverA…xxxxxx$/
      );
      await userEvent.click(
        screen.getByRole('button', { name: 'Accept: spare' })
      );
      const dialog = screen.getByRole('dialog', { name: 'spare' });
      expect(
        within(dialog).getByText(/^Offered by QGiverA…xxxxxx · until /)
      ).toBeInTheDocument();
      expect(
        within(dialog).getByText(/^The owner, QGiverA…xxxxxx, signed a sale/)
      ).toBeInTheDocument();
    });

    it('says why it waits once they own another name, and sends nothing', async () => {
      givers = ['spare', 'newer'];
      renderCard(fresh(), 'open');
      const user = userEvent.setup();
      await user.click(screen.getByRole('button', { name: 'Accept: spare' }));
      const dialog = screen.getByRole('dialog', { name: 'spare' });
      await clickWhenEnabled(
        user,
        within(dialog).getByRole('button', { name: 'Accept for 2.5 QORT' })
      );
      expect(
        await within(dialog).findByText(
          "spare is the owner's primary name, and they own other names now. Qortal can't sell it until they sell or give away the others"
        )
      ).toBeInTheDocument();
      expect(fetchCallsFor('/transactions/process')).toEqual([]);
      expect(qortalCallsFor('BUY_NAME')).toEqual([]);
    });
  });

  it('buys a gift already on sale for the account without sending the sale again', async () => {
    mockNode(() => onSale);
    mockQortalRequest('BUY_NAME', {
      signature: 'buy-sig',
      name: 'spare',
      creatorAddress: TAKER,
    });
    renderCard(fresh(), 'listed');
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Buy: spare' }));
    await clickWhenEnabled(
      user,
      screen.getByRole('button', { name: 'Buy for 2.5 QORT' })
    );
    await screen.findByText(/^Purchase sent\./);
    expect(fetchCallsFor('/transactions/process')).toHaveLength(0);
    expect(qortalCallsFor('BUY_NAME')).toHaveLength(1);
  });

  describe('after the purchase', () => {
    const purchase = {
      type: 'BUY_NAME',
      signature: 'buy-sig',
      name: 'spare',
      creatorAddress: TAKER,
    } as NameTx;

    /** Presses Buy, with this answer from Qortal. */
    async function buy(answer: () => unknown) {
      mockNode(() => onSale);
      mockFetchRoute('/transactions/search', []);
      mockQortalRequest('BUY_NAME', answer);
      const { store } = renderCard(fresh(), 'listed');
      const user = userEvent.setup();
      await user.click(screen.getByRole('button', { name: 'Buy: spare' }));
      await clickWhenEnabled(
        user,
        screen.getByRole('button', { name: 'Buy for 2.5 QORT' })
      );
      return store;
    }
    const buyButton = () =>
      screen.queryByRole('button', { name: 'Buy for 2.5 QORT' });

    it("doesn't say it was sent when no answer came", async () => {
      const store = await buy(() => Promise.reject('The request timed out'));
      expect(
        await screen.findByText(/^Qortal didn't answer in time/)
      ).toBeInTheDocument();
      expect(screen.queryByText(/^Purchase sent/)).toBeNull();
      expect(buyButton()).toBeNull();

      // The node has it after all, and then a block does.
      act(() => store.set(trackTxAtom, purchase));
      expect(screen.getByText(/^Purchase sent/)).toBeInTheDocument();
      expect(screen.queryByText(/^Qortal didn't answer in time/)).toBeNull();
      act(() => {
        store.set(untrackTxAtom, purchase);
        store.set(applyTxAtom, purchase);
      });
      expect(screen.getByText('The name is yours now')).toBeInTheDocument();
      expect(screen.queryByText(/^Purchase sent/)).toBeNull();
      expect(buyButton()).toBeNull();
    });

    it('can be bought again when that came to nothing', async () => {
      const store = await buy(() => purchase);
      expect(await screen.findByText(/^Purchase sent/)).toBeInTheDocument();
      act(() => store.set(untrackTxAtom, purchase));
      expect(screen.queryByText(/^Purchase sent/)).toBeNull();
      expect(buyButton()).toBeEnabled();
    });
  });

  it("isn't offered any more once someone else bought it", async () => {
    mockNode(() => onSale);
    mockQortalRequest('BUY_NAME', () => {
      throw { error: 'refused', message: 'NAME_NOT_FOR_SALE' };
    });
    const gift = fresh();
    const store = createStore();
    store.set(balanceAtom, { address: signedIn, value: 10 });
    const card = (incoming: GiftView[], pastIncoming: GiftView[] = []) => (
      <Provider store={store}>
        <GiftsCard
          incoming={incoming}
          outgoing={[]}
          pastIncoming={pastIncoming}
          primaryForSale={false}
          onChanged={() => {}}
        />
      </Provider>
    );
    const { rerender } = render(card([view(gift, 'listed')]));
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Buy: spare' }));
    const buy = screen.getByRole('button', { name: 'Buy for 2.5 QORT' });
    await clickWhenEnabled(user, buy);
    const retry =
      'The name is on sale at 2.5 QORT now: buy spare before someone else does';
    expect(await screen.findByText(retry)).toBeInTheDocument();
    expect(buy).toBeEnabled();
    // The gifts are read again.
    rerender(card([], [view(gift, 'taken')]));
    expect(
      screen.getByText('Someone else holds spare now')
    ).toBeInTheDocument();
    expect(screen.queryByText(retry)).toBeNull();
    expect(buy).not.toBeInTheDocument();
  });

  it('can be scrolled with the keyboard while there is nothing to press', async () => {
    mockNode();
    renderCard(fresh(), 'open');
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Accept: spare' }));
    const text = within(screen.getByRole('dialog'))
      .getByText('How you get it')
      .closest('.MuiDialogContent-root');
    expect(text).toHaveAttribute('tabindex', '0');
  });

  it('buys one on sale for the account only at its price', async () => {
    // On sale at the gift's price when the gifts were read, then for more.
    mockNode(() => ({ ...onSale, salePrice: '500' }));
    renderCard(fresh(), 'listed');
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Buy: spare' }));
    await clickWhenEnabled(
      user,
      screen.getByRole('button', { name: 'Buy for 2.5 QORT' })
    );
    expect(
      await screen.findByText('The name is on sale at another price now')
    ).toBeInTheDocument();
    expect(qortalCallsFor('BUY_NAME')).toEqual([]);
  });

  it("isn't put on sale at a price that Hub can't buy it at", async () => {
    mockNode();
    renderCard(makeGift('spare', 8.2, { createdAt: Date.now() }), 'open');
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Accept: spare' }));
    await clickWhenEnabled(
      user,
      screen.getByRole('button', { name: 'Accept for 8.2 QORT' })
    );
    expect(
      await screen.findByText(
        'In Hub today, nobody can buy a name at exactly 8.2 QORT. Giver has to offer it at another price'
      )
    ).toBeInTheDocument();
    expect(fetchCallsFor('/transactions/process')).toEqual([]);
    expect(qortalCallsFor('BUY_NAME')).toEqual([]);
  });

  it("can't start while the primary name is for sale", async () => {
    mockNode();
    renderCard(fresh(), 'open', true);
    await userEvent.click(
      screen.getByRole('button', { name: 'Accept: spare' })
    );
    expect(
      screen.getByText(
        "You can't buy a name while your primary name is for sale"
      )
    ).toBeInTheDocument();
    expect(
      await screen.findByRole('button', { name: 'Accept for 2.5 QORT' })
    ).toBeDisabled();
  });

  it("can't start without the price and the fee", async () => {
    mockNode();
    setBalance(2.505);
    renderCard(fresh(), 'open');
    await userEvent.click(
      screen.getByRole('button', { name: 'Accept: spare' })
    );
    expect(
      await screen.findByText('Not enough QORT for this purchase')
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Accept for 2.5 QORT' })
    ).toBeDisabled();
  });

  it('takes exactly the price and the fee as enough', async () => {
    mockNode();
    // In floating point, 0.28 + 0.01 is a little more than 0.29.
    setBalance(0.29);
    renderCard(makeGift('spare', 0.28, { createdAt: Date.now() }), 'open');
    await userEvent.click(
      screen.getByRole('button', { name: 'Accept: spare' })
    );
    await waitFor(() =>
      expect(
        screen.getByRole('button', { name: 'Accept for 0.28 QORT' })
      ).toBeEnabled()
    );
    expect(screen.queryByText('Not enough QORT for this purchase')).toBeNull();
  });

  it('says why an offer can no longer be taken', async () => {
    mockNode();
    const gift = makeGift('spare', 2.5);
    const statuses: Array<[GiftStatus, RegExp]> = [
      ['expired', /^The offer ran out: Giver has to make it again$/],
      ['taken', /^Someone else holds spare now$/],
      ['elsewhere', /^The owner has spare on sale at another price/],
      ['given', /^The name is yours now$/],
    ];
    for (const [status, text] of statuses) {
      const { unmount } = render(
        <Provider store={createStore()}>
          <AcceptGiftDialog
            view={view(gift, status)}
            primaryForSale={false}
            purchase={null}
            onClose={() => {}}
            onChanged={() => {}}
          />
        </Provider>
      );
      expect(await screen.findByText(text)).toBeInTheDocument();
      expect(
        screen.queryByRole('button', { name: /Accept for|Buy for/ })
      ).toBeNull();
      unmount();
    }
  });

  it('waits for a pending purchase of the name', () => {
    mockNode();
    render(
      <Provider store={createStore()}>
        <AcceptGiftDialog
          view={view(fresh(), 'listed')}
          primaryForSale={false}
          purchase={
            {
              type: 'BUY_NAME',
              signature: 'buy-sig',
              name: 'spare',
              status: 'PENDING',
            } as NameTransactions
          }
          onClose={() => {}}
          onChanged={() => {}}
        />
      </Provider>
    );
    expect(screen.getByText(/^Purchase sent/)).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Buy for 2.5 QORT' })
    ).toBeNull();
  });
});
