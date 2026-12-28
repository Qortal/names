import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createStore, Provider } from 'jotai';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import '../../i18n/i18n';
import { resetNamesApiCaches } from '../../api/names';
import { pendingTxsAtom, type PendingTxsState } from '../../state/global/names';
import { mockFetchRoute } from '../../test/setup';
import { SellPicker } from './SellPicker';

const NAMES = [
  'Harbor',
  'Quest',
  'Qrent',
  'Qrant',
  'Quiet',
  ...Array.from({ length: 20 }, (_, i) => `Spare ${i + 1}`),
];

function renderPicker(names = NAMES, pending: PendingTxsState = {}) {
  const onPick = vi.fn();
  const store = createStore();
  store.set(pendingTxsAtom, pending);
  render(
    <Provider store={store}>
      <SellPicker
        names={names.map((name) => ({ name, owner: 'QTestAddress' }))}
        primaryName="Harbor"
        forSale={new Set(['Qrent'])}
        inAuction={new Set()}
        isPending={() => false}
        onPick={onPick}
        onClose={() => {}}
      />
    </Provider>
  );
  return onPick;
}

/** The names listed, by what each row says (the avatar's letter is hidden). */
const listed = () =>
  within(screen.getByRole('dialog', { name: 'Sell a name' }))
    .getAllByRole('button')
    .filter((item) => item.textContent !== 'Cancel')
    .map(
      (item) => item.querySelector('.MuiListItemText-root')?.textContent ?? ''
    );

beforeEach(() => {
  resetNamesApiCaches();
  mockFetchRoute('/arbitrary/resources/search', []);
});

describe('Sell a name', () => {
  it('has no search for 20 names or fewer', () => {
    renderPicker(NAMES.slice(0, 20));
    expect(screen.queryByRole('searchbox')).toBeNull();
  });

  it('has no primary name to sell while a second one is on its way', () => {
    renderPicker(['Harbor'], {
      BUY_NAME: {
        sig: { type: 'BUY_NAME', name: 'Quest', status: 'PENDING' },
      },
    } as unknown as PendingTxsState);
    expect(listed()).toEqual([
      'HarborCannot sell primary name while having other names',
    ]);
  });

  it('finds a name among more than 20, keeping why one cannot be sold', async () => {
    renderPicker();
    const search = screen.getByRole('searchbox', { name: 'Search your names' });
    expect(search).toHaveFocus();
    await userEvent.type(search, 'qr');
    expect(listed()).toEqual(['QrentFor sale', 'Qrant']);
  });

  it('says when nothing matches', async () => {
    renderPicker();
    await userEvent.type(
      screen.getByRole('searchbox', { name: 'Search your names' }),
      'zz'
    );
    expect(screen.getByText('No names match “zz”')).toBeInTheDocument();
  });

  it('picks the first match that can be sold with Enter', async () => {
    const onPick = renderPicker();
    await userEvent.type(
      screen.getByRole('searchbox', { name: 'Search your names' }),
      'qr'
    );
    // Qrent is already for sale: Qrant is the one, and it is marked.
    expect(screen.getByRole('button', { name: 'Qrant' })).toHaveClass(
      'Mui-selected'
    );
    await userEvent.keyboard('{Enter}');
    expect(onPick).toHaveBeenCalledWith('Qrant');
  });

  it('moves between the search and the names with the arrow keys', async () => {
    const onPick = renderPicker();
    const search = screen.getByRole('searchbox', { name: 'Search your names' });
    await userEvent.type(search, 'qu');
    await userEvent.keyboard('{ArrowDown}');
    expect(screen.getByRole('button', { name: 'Quest' })).toHaveFocus();
    await userEvent.keyboard('{ArrowDown}');
    expect(screen.getByRole('button', { name: 'Quiet' })).toHaveFocus();
    await userEvent.keyboard('{ArrowUp}{ArrowUp}');
    expect(search).toHaveFocus();
    await userEvent.keyboard('{ArrowDown}{Enter}');
    expect(onPick).toHaveBeenCalledWith('Quest');
  });
});
