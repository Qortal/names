import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useGlobal } from 'qapp-core';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import '../../i18n/i18n';
import { resetGiftCaches } from '../../api/gifts';
import { resetNamesApiCaches } from '../../api/names';
import type { ModalFunctionsSellName } from '../../hooks/useModal';
import {
  GIVER,
  giftPackage,
  mockSales,
  toBase64,
} from '../../test/giftFixtures';
import { makeGlobalMock } from '../../test/qappCoreMock';
import { mockFetchRoute, mockQortalRequest } from '../../test/setup';
import { SellNameModal } from './SellDialogs';

vi.mock('qapp-core', () =>
  import('../../test/qappCoreMock').then((m) => m.qappCoreModuleMock())
);

beforeEach(() => {
  resetGiftCaches();
  resetNamesApiCaches();
  mockFetchRoute('/transactions/unitfee', '1000000');
  // No gifts.
  mockFetchRoute('/arbitrary/resources/search', []);
});

function openSell() {
  const onOk = vi.fn();
  const modal = {
    isShow: true,
    data: 'spare',
    show: vi.fn(),
    onOk,
    onCancel: vi.fn(),
  } as unknown as ModalFunctionsSellName;
  render(<SellNameModal modalFunctionsSellName={modal} />);
  return { onOk, user: userEvent.setup({ delay: null }) };
}

const priceField = () => screen.getByPlaceholderText('Choose selling price');
const go = () => screen.getByRole('button', { name: 'Continue' });

describe('an auction of a name offered as a gift', () => {
  const start = () => screen.getByRole('button', { name: 'Start the auction' });
  const UNCHECKED =
    "Your node couldn't check whether spare is offered to someone. Try again";
  /** The giver's one package, published a minute ago. */
  function offerSpare() {
    const created = Date.now() - 60_000;
    const pkg = giftPackage('spare', 1, { createdAt: created });
    mockFetchRoute('/names/', { name: 'Giver', owner: GIVER });
    mockQortalRequest('FETCH_QDN_RESOURCE', 'ZW5jcnlwdGVk');
    mockQortalRequest('DECRYPT_DATA', toBase64(pkg));
    mockSales(false);
    return [
      {
        name: 'Giver',
        identifier: pkg.packageIdentifier,
        size: 1300,
        created,
      },
    ];
  }
  beforeEach(() => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.mocked(useGlobal).mockReturnValue(
      makeGlobalMock({ address: GIVER }) as unknown as ReturnType<
        typeof useGlobal
      >
    );
  });

  it("doesn't start before the node says that it isn't", async () => {
    let answer: (rows: object[]) => void = () => {};
    mockFetchRoute(
      '/arbitrary/resources/search',
      () => new Promise((resolve) => (answer = resolve))
    );
    const { user } = openSell();
    await user.click(screen.getByRole('button', { name: 'Auction' }));
    expect(start()).toBeDisabled();
    expect(start()).toHaveAccessibleDescription('Checking…');
    answer([]);
    await waitFor(() => expect(start()).toBeEnabled());
    expect(start()).not.toHaveAccessibleDescription('Checking…');
  });

  it("doesn't start while the node can't say, and asks again", async () => {
    let rows: object[] | null = null;
    mockFetchRoute(
      '/arbitrary/resources/search',
      () => rows ?? new Response('', { status: 503 })
    );
    const { user } = openSell();
    await user.click(screen.getByRole('button', { name: 'Auction' }));
    expect(await screen.findByText(UNCHECKED)).toBeInTheDocument();
    expect(start()).toBeDisabled();
    // A package of the last day that can't be opened may be an offer of it.
    rows = offerSpare();
    mockQortalRequest('DECRYPT_DATA', () => {
      throw 'The request timed out';
    });
    const again = () => screen.getByRole('button', { name: 'Check again' });
    await user.click(again());
    expect(await screen.findByText(UNCHECKED)).toBeInTheDocument();
    expect(start()).toBeDisabled();
    // An older one can't be taken any more.
    rows = [{ ...rows[0], created: Date.now() - 25 * 3_600_000 }];
    await user.click(again());
    await waitFor(() => expect(start()).toBeEnabled());
    expect(screen.queryByText(UNCHECKED)).toBeNull();
  });

  it('waits until the offer is over: they could take the name meanwhile', async () => {
    mockFetchRoute('/arbitrary/resources/search', offerSpare());
    const { user } = openSell();
    await user.click(screen.getByRole('button', { name: 'Auction' }));
    expect(
      await screen.findByText(
        /^spare is offered to Taker until .+\. They could take it while people bid, so it can only be auctioned after that$/
      )
    ).toBeInTheDocument();
    expect(start()).toBeDisabled();
    // A sale at a price ends the offer at once: that stays the giver's choice.
    await user.click(screen.getByRole('button', { name: 'At a price' }));
    await user.type(priceField(), '5');
    expect(go()).toBeEnabled();
  });
});

describe('the price of a name', () => {
  it('asks what "1,000" means instead of selling for 1 QORT', async () => {
    const { onOk, user } = openSell();
    await user.type(priceField(), '1,000');
    // It stays as typed, with what to type instead.
    expect(priceField()).toHaveValue('1,000');
    expect(
      screen.getByText('This can mean two amounts: type 1000 or 1')
    ).toBeInTheDocument();
    expect(go()).toBeDisabled();
    expect(onOk).not.toHaveBeenCalled();
  });

  it('asks for "1.000,50" with digits only', async () => {
    const { user } = openSell();
    await user.type(priceField(), '1.000,50');
    expect(
      screen.getByText(
        'Type it with digits only, and one dot or comma before the decimals'
      )
    ).toBeInTheDocument();
    expect(go()).toBeDisabled();
  });

  it('takes no price that Hub would sell it at a bit below', async () => {
    const { user } = openSell();
    await user.type(priceField(), '8.2');
    expect(
      screen.getByText(
        'In Hub today, nobody can buy a name at exactly 8.2 QORT. Take 8.21, for example'
      )
    ).toBeInTheDocument();
    expect(go()).toBeDisabled();
    await user.type(priceField(), '1');
    expect(go()).toBeEnabled();
  });

  it('says beside the button what it will be sold for', async () => {
    const { onOk, user } = openSell();
    await user.type(priceField(), '1000');
    expect(screen.getByText('Price: 1,000 QORT')).toBeInTheDocument();
    expect(go()).toHaveAccessibleDescription('Price: 1,000 QORT');
    await user.clear(priceField());
    expect(screen.queryByText(/^Price:/)).toBeNull();
    await user.type(priceField(), '2,5');
    expect(screen.getByText('Price: 2.5 QORT')).toBeInTheDocument();
    await user.click(go());
    expect(onOk).toHaveBeenCalledWith({ kind: 'price', price: 2.5 });
  });
});

describe('the amounts of an auction', () => {
  const openAuction = async () => {
    const all = openSell();
    await all.user.click(screen.getByRole('button', { name: 'Auction' }));
    return all;
  };
  const field = (name: RegExp) => screen.getByRole('textbox', { name });
  const start = () => screen.getByRole('button', { name: 'Start the auction' });

  it('asks what each one means instead of starting at another amount', async () => {
    const { onOk, user } = await openAuction();
    await user.type(field(/Starting bid/), '2,500');
    expect(field(/Starting bid/)).toHaveValue('2,500');
    expect(
      screen.getByText('This can mean two amounts: type 2500 or 2,5')
    ).toBeInTheDocument();
    await user.click(start());
    expect(onOk).not.toHaveBeenCalled();

    await user.clear(field(/Starting bid/));
    await user.type(field(/Starting bid/), '2500');
    await user.type(field(/Reserve/), '5,000');
    await user.click(start());
    expect(onOk).not.toHaveBeenCalled();
    expect(screen.getByText('Check the reserve')).toBeInTheDocument();

    await user.clear(field(/Reserve/));
    await user.type(field(/Buy now/), '1.000,50');
    await user.click(start());
    expect(onOk).not.toHaveBeenCalled();
  });

  it('starts at no price that nobody could buy it at', async () => {
    const { onOk, user } = await openAuction();
    await user.type(field(/Starting bid/), '8.2');
    await user.click(start());
    expect(onOk).not.toHaveBeenCalled();
    expect(screen.getByText('Check the starting bid')).toBeInTheDocument();
    expect(screen.getByText(/exactly 8\.2 QORT/)).toBeInTheDocument();

    await user.clear(field(/Starting bid/));
    await user.type(field(/Starting bid/), '5');
    await user.type(field(/Buy now/), '10.2');
    // Nobody pays the reserve itself, only a bid that reaches it.
    await user.type(field(/Reserve/), '8.2');
    await user.click(start());
    expect(onOk).not.toHaveBeenCalled();
    expect(screen.getByText('Check the buy-now price')).toBeInTheDocument();
    expect(screen.queryByText(/exactly 8\.2 QORT/)).toBeNull();
  });

  it('says beside the button what they are', async () => {
    const { onOk, user } = await openAuction();
    await user.type(field(/Starting bid/), '2,5');
    await user.type(field(/Reserve/), '1000');
    await user.type(field(/Buy now/), '2500');
    expect(start()).toHaveAccessibleDescription(
      'Starting bid: 2.5 QORT · Reserve: 1,000 QORT · Buy now: 2,500 QORT'
    );
    await user.click(start());
    expect(onOk).toHaveBeenCalledWith(
      expect.objectContaining({
        kind: 'auction',
        terms: expect.objectContaining({
          startingBid: 2.5,
          reserve: 1000,
          buyNow: 2500,
        }),
      })
    );
  });
});
