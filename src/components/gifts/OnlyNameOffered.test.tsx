import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createStore, Provider } from 'jotai';
import { useGlobal } from 'qapp-core';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import '../../i18n/i18n';
import { resetGiftCaches } from '../../api/gifts';
import { resetNamesApiCaches } from '../../api/names';
import {
  balanceAtom,
  namesAtom,
  primaryNameAtom,
} from '../../state/global/names';
import {
  GIVER,
  GIVER_KEY,
  giftPackage,
  makeGift,
  mockSales,
  OTHER,
  toBase64,
} from '../../test/giftFixtures';
import { makeGlobalMock } from '../../test/qappCoreMock';
import {
  fetchCallsFor,
  mockFetchRoute,
  mockQortalRequest,
} from '../../test/setup';
import { SaleDialog } from '../market/SaleDialog';
import RegisterName from '../RegisterName';
import { AcceptGiftDialog } from './AcceptGiftDialog';
import { OnlyNameOffered } from './OnlyNameOffered';

vi.mock('qapp-core', () =>
  import('../../test/qappCoreMock').then((m) => m.qappCoreModuleMock())
);

const SEARCH = '/arbitrary/resources/search';
const WARNING =
  /^spare is offered to Taker until .+\. If you get another name before they accept, Qortal refuses to sell spare$/;

/** The account offered "spare" to Taker a minute ago, under that name. */
function offerSpare() {
  const created = Date.now() - 60_000;
  const pkg = giftPackage('spare', 1, { createdAt: created });
  mockFetchRoute(SEARCH, [
    {
      name: 'spare',
      identifier: pkg.packageIdentifier,
      size: 1300,
      created,
    },
  ]);
  mockQortalRequest('FETCH_QDN_RESOURCE', 'ZW5jcnlwdGVk');
  mockQortalRequest('DECRYPT_DATA', toBase64(pkg));
}

function renderAs(ui: ReactNode, names = ['spare']) {
  const store = createStore();
  store.set(
    namesAtom,
    names.map((name) => ({ name, owner: GIVER }))
  );
  store.set(primaryNameAtom, 'spare');
  store.set(balanceAtom, { address: GIVER, value: 100 });
  render(<Provider store={store}>{ui}</Provider>);
}

beforeEach(() => {
  resetGiftCaches();
  resetNamesApiCaches();
  vi.mocked(useGlobal).mockReturnValue(
    makeGlobalMock({
      address: GIVER,
      name: 'spare',
      publicKey: GIVER_KEY,
    }) as unknown as ReturnType<typeof useGlobal>
  );
  mockFetchRoute('/names/', { name: 'spare', owner: GIVER, isForSale: false });
  mockFetchRoute('/names/lantern', {
    name: 'lantern',
    owner: OTHER,
    isForSale: true,
    salePrice: '3',
  });
  mockFetchRoute('/names/primary/', {});
  mockFetchRoute('/transactions/unitfee', '1000000');
  mockSales(false);
  mockFetchRoute('/arbitrary/resources/searchsimple', []);
});

describe('getting another name while the only one is offered', () => {
  it.each<[string, ReactNode, string?]>([
    ['registering one', <RegisterName />, 'New name'],
    [
      'buying one',
      <SaleDialog
        item={{
          name: 'lantern',
          price: 3,
          owner: OTHER,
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
    [
      'accepting one',
      <AcceptGiftDialog
        view={{
          gift: makeGift('lantern', 2, {
            createdAt: Date.now(),
            transferor: { address: OTHER, name: null, publicKey: GIVER_KEY },
          }),
          status: 'open',
          payback: null,
        }}
        primaryForSale={false}
        purchase={null}
        onClose={() => {}}
        onChanged={() => {}}
      />,
    ],
  ])('is warned about when %s', async (_how, ui, button) => {
    offerSpare();
    renderAs(ui);
    if (button)
      await userEvent.click(screen.getByRole('button', { name: button }));
    expect(await screen.findByText(WARNING)).toBeInTheDocument();
  });

  it('is nothing to warn about without an offer', async () => {
    mockFetchRoute(SEARCH, []);
    renderAs(<OnlyNameOffered />);
    await vi.waitFor(() => expect(fetchCallsFor(SEARCH)).toHaveLength(1));
    await act(async () => {});
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it("doesn't look for one when the account has other names", async () => {
    offerSpare();
    renderAs(<OnlyNameOffered />, ['spare', 'extra']);
    await act(async () => {});
    expect(fetchCallsFor(SEARCH)).toEqual([]);
    expect(screen.queryByRole('alert')).toBeNull();
  });
});
