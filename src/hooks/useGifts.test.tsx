import { render, renderHook, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createStore, Provider } from 'jotai';
import { showError, showSuccess } from 'qapp-core';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import '../i18n/i18n';
import { resetGiftCaches, type GiftPackage } from '../api/gifts';
import { resetNamesApiCaches } from '../api/names';
import { resetPaybacks } from '../api/paybacks';
import { GiftsCard } from '../components/gifts/GiftsCard';
import {
  giftPackage,
  GIVER,
  GIVER_KEY,
  OTHER,
  signatureOf,
  TAKER,
  toBase64,
} from '../test/giftFixtures';
import {
  fetchCallsFor,
  mockFetchRoute,
  mockQortalRequest,
  qortalCallsFor,
} from '../test/setup';
import { useGifts } from './useGifts';

vi.mock('qapp-core', () =>
  import('../test/qappCoreMock').then((m) => m.qappCoreModuleMock())
);

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
/** When the gifts were made. */
const T0 = Date.now() - 3 * HOUR;

interface Tx {
  type: 'BUY_NAME' | 'PAYMENT';
  signature: string;
  timestamp: number;
  /** Missing while no block has it. */
  blockHeight?: number;
  creatorAddress: string;
  recipient?: string;
  seller?: string;
  name?: string;
  amount: string;
}

/** The node: packages on QDN, who owns which name, and the transactions. */
const node = {
  packages: [] as Array<{ name: string; created: number; pkg: GiftPackage }>,
  owners: {} as Record<string, string>,
  txs: [] as Tx[],
  /** The names whose offer nobody accepted: no block has its sale. */
  unused: [] as string[],
  /** Paths it doesn't answer for now. */
  away: [] as string[],
};

/** A gift of `name` from Giver to Taker; `key` tells two offers of one name apart. */
const offer = (name: string, amount: number, created: number, key = name) => ({
  name: 'Giver',
  created,
  pkg: giftPackage(name, amount, {
    createdAt: created,
    packageIdentifier: `nba-transfer-qgixxxx-qrexxxx-20261228-${key}`,
  }),
});

const bought = (
  name: string,
  amount: string,
  minutes: number,
  height = 100 + minutes
): Tx => ({
  type: 'BUY_NAME',
  signature: `buy-${name}-${minutes}`,
  timestamp: T0 + minutes * MINUTE,
  blockHeight: height,
  creatorAddress: TAKER,
  seller: GIVER,
  name,
  amount,
});

const paid = (
  amount: string,
  minutes: number,
  extra: Partial<Tx> = {}
): Tx => ({
  type: 'PAYMENT',
  signature: `pay-${amount}-${minutes}-${extra.recipient ?? ''}`,
  timestamp: T0 + minutes * MINUTE,
  blockHeight: 100 + minutes,
  creatorAddress: GIVER,
  recipient: TAKER,
  amount,
  ...extra,
});

beforeEach(() => {
  resetGiftCaches();
  resetNamesApiCaches();
  resetPaybacks();
  vi.mocked(showError).mockClear();
  vi.mocked(showSuccess).mockClear();
  vi.spyOn(console, 'error').mockImplementation(() => {});
  Object.assign(node, {
    packages: [offer('spare', 1, T0)],
    owners: { Giver: GIVER, spare: TAKER },
    txs: [bought('spare', '1.00000000', 1)],
    unused: [],
    away: [],
  });
  const served = (path: string, answer: (url: URL) => unknown) =>
    mockFetchRoute(path, (url) =>
      node.away.some((part) => (url.pathname + url.search).includes(part))
        ? new Response('busy', { status: 503 })
        : answer(url)
    );
  served('/names/', (url) => {
    const name = decodeURIComponent(url.pathname.slice('/names/'.length));
    return node.owners[name]
      ? { name, owner: node.owners[name], isForSale: false }
      : { error: 401, message: 'name unknown' };
  });
  served('/arbitrary/resources/search', () =>
    node.packages.map(({ name, created, pkg }) => ({
      name,
      created,
      identifier: pkg.packageIdentifier,
      size: 1300,
    }))
  );
  served('/transactions/signature/', ({ pathname }) => {
    const pkg = node.packages.find(
      ({ pkg }) =>
        pathname.endsWith(signatureOf(pkg.sellerSignedTransaction)) &&
        !node.unused.includes(pkg.transferName)
    );
    return pkg
      ? { creatorAddress: GIVER, blockHeight: 100 }
      : new Response('{"error":311}', { status: 404 });
  });
  // By address, Core finds only what is in a block.
  served('/transactions/search', ({ searchParams: query }) => {
    const offset = Number(query.get('offset') ?? 0);
    return node.txs
      .filter(
        (tx) =>
          tx.type === query.get('txType') &&
          tx.blockHeight !== undefined &&
          [tx.creatorAddress, tx.recipient, tx.seller].includes(
            query.get('address') ?? ''
          )
      )
      .sort((a, b) => b.timestamp - a.timestamp)
      .slice(offset, offset + Number(query.get('limit')));
  });
  served('/transactions/unconfirmed', ({ searchParams: query }) =>
    node.txs.filter(
      (tx) =>
        tx.type === query.get('txType') &&
        tx.blockHeight === undefined &&
        query.get('creator') === GIVER_KEY
    )
  );
  mockQortalRequest(
    'FETCH_QDN_RESOURCE',
    (request) => `enc:${String(request.identifier)}`
  );
  mockQortalRequest('DECRYPT_DATA', (request) =>
    toBase64(
      node.packages.find(
        ({ pkg }) => `enc:${pkg.packageIdentifier}` === request.encryptedData
      )?.pkg
    )
  );
});

/** What the account's gifts read as: name, then what became of the price. */
async function giverSees() {
  const { result } = renderHook(() => useGifts(GIVER));
  await waitFor(() => expect(result.current.status).toBe('ready'));
  const { outgoing, past } = result.current;
  return {
    now: outgoing.map((v) => `${v.gift.pkg.transferName} ${v.payback}`),
    past: past.outgoing.map((v) => `${v.gift.pkg.transferName} ${v.payback}`),
  };
}

describe('a name renamed since', () => {
  it('leaves nothing to do for either side', async () => {
    node.owners = { Giver: GIVER, renamed: TAKER };
    node.txs = [];
    for (const address of [TAKER, GIVER]) {
      const { result } = renderHook(() => useGifts(address));
      await waitFor(() => expect(result.current.status).toBe('ready'));
      const { incoming, outgoing, past } = result.current;
      expect([...incoming, ...outgoing]).toEqual([]);
      expect(
        [...past.incoming, ...past.outgoing].map((view) => view.status)
      ).toEqual(['gone']);
    }
  });
});

describe('the price of a gift', () => {
  it('is due until one payment of it went back', async () => {
    expect(await giverSees()).toEqual({ now: ['spare due'], past: [] });
    node.txs.push(paid('1.00000000', 5));
    expect(await giverSees()).toEqual({ now: [], past: ['spare sent'] });
  });

  it('is settled for one gift by one payment', async () => {
    node.packages.unshift(offer('extra', 1, T0 + 1000));
    node.owners.extra = TAKER;
    node.txs.push(bought('extra', '1.00000000', 2), paid('1.00000000', 5));
    // They paid 2 QORT and got 1 back.
    expect(await giverSees()).toEqual({
      now: ['extra due'],
      past: ['spare sent'],
    });
    node.txs.push(paid('1.00000000', 6));
    expect((await giverSees()).now).toEqual([]);
  });

  it('is looked for back to the purchase, however much was paid since', async () => {
    node.txs.push(
      paid('1.00000000', 5),
      ...Array.from({ length: 230 }, (_, i) =>
        paid('0.10000000', 6 + i / 10, {
          recipient: OTHER,
          signature: `later-${i}`,
        })
      )
    );
    expect(await giverSees()).toEqual({ now: [], past: ['spare sent'] });
    expect(
      fetchCallsFor('/transactions/search?txType=PAYMENT').map((path) =>
        new URLSearchParams(path.split('?')[1]).get('offset')
      )
    ).toEqual(['0', '100', '200']);
  });

  it('is on its way back while no block has the payment', async () => {
    node.txs.push(paid('1.00000000', 5, { blockHeight: undefined }));
    expect(await giverSees()).toEqual({ now: [], past: ['spare sent'] });
  });

  it("isn't due when they bought the name another way", async () => {
    // The offer ran out, and they bought it at the same price in a public sale.
    node.unused = ['spare'];
    expect(await giverSees()).toEqual({ now: [], past: ['spare none'] });
  });

  it("isn't due twice when the offer was made twice", async () => {
    node.packages = [
      offer('spare', 1, T0, 'second'),
      offer('spare', 1, T0 - 40 * HOUR, 'first'),
    ];
    expect(await giverSees()).toEqual({
      now: ['spare due'],
      past: ['spare none'],
    });
  });

  it('is due whatever they did with the name since', async () => {
    // Renamed, sold on, given back.
    const since: Array<Record<string, string>> = [
      { renamed: TAKER },
      { spare: OTHER },
      { spare: GIVER },
    ];
    for (const owners of since) {
      node.owners = { Giver: GIVER, ...owners };
      expect(await giverSees()).toEqual({ now: ['spare due'], past: [] });
    }
  });

  it('counts by blocks, not only by the clocks of two computers', async () => {
    // Sent to them first, so that they could accept.
    node.txs = [paid('1.00000000', 1), bought('spare', '1.00000000', 3)];
    expect((await giverSees()).now).toEqual(['spare due']);
    // The giver's clock is behind: the payment's time is before the purchase's.
    node.txs = [
      bought('spare', '1.00000000', 3),
      paid('1.00000000', 1, { blockHeight: 105 }),
    ];
    expect((await giverSees()).past).toEqual(['spare sent']);
    // Theirs is behind: it was sent to them first all the same.
    node.txs = [
      paid('1.00000000', 3, { blockHeight: 101 }),
      bought('spare', '1.00000000', 1, 103),
    ];
    expect((await giverSees()).now).toEqual(['spare due']);
  });

  it('stays unknown while another offer to them cannot be opened', async () => {
    node.packages.unshift(offer('extra', 1, T0 + 1000));
    node.owners.extra = TAKER;
    // One of the two went back: the older one's, which can't be read now.
    node.txs.push(bought('extra', '1.00000000', 2), paid('1.00000000', 5));
    let opens = false;
    mockQortalRequest('FETCH_QDN_RESOURCE', ({ identifier }) => {
      if (!opens && String(identifier).endsWith('-spare'))
        throw 'The request timed out';
      return `enc:${String(identifier)}`;
    });
    expect(await giverSees()).toEqual({ now: ['extra unknown'], past: [] });
    opens = true;
    expect(await giverSees()).toEqual({
      now: ['extra due'],
      past: ['spare sent'],
    });
  });

  it('stays unknown while the node cannot say', async () => {
    node.txs.push(paid('1.00000000', 5));
    for (const path of [
      // First, as a sale found in a block isn't asked for again.
      '/transactions/signature/',
      'search?txType=PAYMENT',
      'unconfirmed',
      'search?txType=BUY_NAME',
    ]) {
      node.away = [path];
      expect(await giverSees()).toEqual({ now: ['spare unknown'], past: [] });
    }
  });
});

/** My names' gift card, wired as the page does it. */
function Card() {
  const gifts = useGifts(GIVER);
  return (
    <GiftsCard
      incoming={gifts.incoming}
      outgoing={gifts.outgoing}
      primaryForSale={false}
      onChanged={gifts.reload}
    />
  );
}

describe('sending the price back', () => {
  const user = userEvent.setup({ delay: null });
  const backButtons = () =>
    screen.queryAllByRole('button', { name: 'Send 1 QORT back' });

  async function openCard(store = createStore()) {
    const { unmount } = render(
      <Provider store={store}>
        <Card />
      </Provider>
    );
    await screen.findByRole('region', { name: 'Name gifts' });
    return { store, leave: unmount };
  }

  beforeEach(() => {
    // Hub sends it, and the node has it at once, in no block yet.
    mockQortalRequest('SEND_COIN', (request) => {
      const tx = paid(Number(request.amount).toFixed(8), 170, {
        signature: `sent-${node.txs.length}`,
        blockHeight: undefined,
      });
      node.txs.push(tx);
      return tx;
    });
  });

  it('pays one gift, and leaves the other of the same price to pay', async () => {
    node.packages.unshift(offer('extra', 1, T0 + 1000));
    node.owners.extra = TAKER;
    node.txs.push(bought('extra', '1.00000000', 2));
    await openCard();
    expect(backButtons()).toHaveLength(2);
    // The newer one, on the first line.
    await user.click(backButtons()[0]);
    await waitFor(() => expect(backButtons()).toHaveLength(1));
    expect(screen.getByText(/^spare · to/)).toBeInTheDocument();
    expect(screen.queryByText(/^extra · to/)).toBeNull();
    expect(qortalCallsFor('SEND_COIN')).toEqual([
      { action: 'SEND_COIN', coin: 'QORT', recipient: TAKER, amount: 1 },
    ]);
    await user.click(backButtons()[0]);
    await waitFor(() => expect(backButtons()).toHaveLength(0));
    expect(qortalCallsFor('SEND_COIN')).toHaveLength(2);
  });

  it('pays one at a time, also after leaving the page and coming back', async () => {
    node.packages.unshift(offer('extra', 1, T0 + 1000));
    node.owners.extra = TAKER;
    node.txs.push(bought('extra', '1.00000000', 2));
    let answer: (tx: Tx) => void = () => {};
    mockQortalRequest(
      'SEND_COIN',
      () => new Promise((resolve) => (answer = resolve))
    );
    const { store, leave } = await openCard();
    await user.click(backButtons()[0]);
    await waitFor(() => expect(qortalCallsFor('SEND_COIN')).toHaveLength(1));
    // Hub shows one request at a time: a second would take its place.
    for (const button of backButtons()) expect(button).toBeDisabled();
    leave();
    await openCard(store);
    expect(backButtons()).toHaveLength(2);
    for (const button of backButtons()) expect(button).toBeDisabled();

    const tx = paid('1.00000000', 170, { blockHeight: undefined });
    node.txs.push(tx);
    answer(tx);
    await waitFor(() => expect(backButtons()[0]).toBeEnabled());
    expect(qortalCallsFor('SEND_COIN')).toHaveLength(1);
  });

  it("isn't due again when the node read next doesn't have the payment yet", async () => {
    mockQortalRequest('SEND_COIN', () =>
      paid('1.00000000', 170, { blockHeight: undefined })
    );
    await openCard();
    await user.click(backButtons()[0]);
    await waitFor(() => expect(backButtons()).toHaveLength(0));
    expect((await giverSees()).past).toEqual(['spare sent']);
  });

  it.each([
    // The node's own answer to a request that takes too long, or none at all.
    ['times out', () => Promise.reject('The request timed out')],
    ['comes empty', () => null],
  ])("isn't asked for again when the answer %s", async (_how, answer) => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      mockQortalRequest('SEND_COIN', answer);
      const { leave } = await openCard();
      await user.click(backButtons()[0]);
      await waitFor(() =>
        expect(showError).toHaveBeenCalledWith(
          expect.stringMatching(/^Qortal didn't answer in time/),
          expect.anything()
        )
      );
      // It may be on its way: nobody can say yet.
      const again = await screen.findByRole('button', { name: 'Check again' });
      expect(backButtons()).toHaveLength(0);
      await user.click(again);
      await waitFor(() => expect(again).toBeEnabled());
      expect(backButtons()).toHaveLength(0);
      leave();
      await vi.advanceTimersByTimeAsync(14 * MINUTE);
      expect((await giverSees()).now).toEqual(['spare unknown']);
      // It went out after all, or never will.
      node.txs.push(paid('1.00000000', 170, { blockHeight: undefined }));
      expect((await giverSees()).past).toEqual(['spare sent']);
      node.txs.pop();
      await vi.advanceTimersByTimeAsync(MINUTE);
      expect((await giverSees()).now).toEqual(['spare due']);
      expect(qortalCallsFor('SEND_COIN')).toHaveLength(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it('sends nothing when it was sent from elsewhere meanwhile', async () => {
    await openCard();
    node.txs.push(paid('1.00000000', 5));
    await user.click(backButtons()[0]);
    await waitFor(() => expect(backButtons()).toHaveLength(0));
    expect(qortalCallsFor('SEND_COIN')).toEqual([]);
    expect(showSuccess).toHaveBeenCalledWith(
      'It was already sent back, so nothing was sent now'
    );
  });

  it('sends nothing while the node cannot say whether it was sent', async () => {
    await openCard();
    node.away = ['txType=PAYMENT'];
    await user.click(backButtons()[0]);
    const again = await screen.findByRole('button', { name: 'Check again' });
    expect(backButtons()).toHaveLength(0);
    expect(
      screen.getByText("Couldn't check the payments for it")
    ).toBeInTheDocument();
    expect(qortalCallsFor('SEND_COIN')).toEqual([]);
    expect(showError).toHaveBeenCalledWith(
      "Your node couldn't say whether it was sent back already, so nothing was sent. Try again"
    );
    node.away = [];
    await user.click(again);
    await waitFor(() => expect(backButtons()).toHaveLength(1));
  });

  it('says what the node refused, and keeps the button', async () => {
    // Hub hands the node's refusal back as an answer.
    mockQortalRequest('SEND_COIN', { error: 122, message: 'NO_BALANCE' });
    await openCard();
    await user.click(backButtons()[0]);
    await waitFor(() =>
      expect(showError).toHaveBeenCalledWith(
        "Couldn't send the payment: NO_BALANCE"
      )
    );
    expect(showSuccess).not.toHaveBeenCalled();
    await waitFor(() => expect(backButtons()[0]).toBeEnabled());
  });

  it('says nothing when the person says no in Hub', async () => {
    mockQortalRequest('SEND_COIN', () => {
      throw {
        error: 'User declined request',
        message: 'User declined request',
      };
    });
    await openCard();
    await user.click(backButtons()[0]);
    await waitFor(() => expect(qortalCallsFor('SEND_COIN')).toHaveLength(1));
    await waitFor(() => expect(backButtons()[0]).toBeEnabled());
    expect(showError).not.toHaveBeenCalled();
  });
});
