import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createStore, Provider } from 'jotai';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import '../../i18n/i18n';
import { resetNamesApiCaches } from '../../api/names';
import { avatarVersionsAtom } from '../../state/global/names';
import { fetchCallsFor, mockFetchRoute } from '../../test/setup';
import { avatarUrl, nameInitial } from '../../utils/avatar';
import { NameAvatar } from './NameAvatar';

function renderAvatars(names: string[]) {
  const store = createStore();
  render(
    <Provider store={store}>
      {names.map((name) => (
        <div key={name} data-testid={name}>
          <NameAvatar name={name} />
        </div>
      ))}
    </Provider>
  );
  return store;
}

const imageOf = (name: string) => screen.getByTestId(name).querySelector('img');

beforeEach(() => {
  resetNamesApiCaches();
});

describe('NameAvatar', () => {
  it('asks once for every avatar on screen and loads only those that exist', async () => {
    const search = vi.fn(() => [{ name: 'alice' }]);
    mockFetchRoute('/arbitrary/resources/searchsimple', search);
    renderAvatars(['alice', 'bob']);
    // The letters show while the check runs.
    expect(screen.getByTestId('alice')).toHaveTextContent('A');
    await vi.waitFor(() => expect(imageOf('alice')).not.toBeNull());
    expect(imageOf('alice')).toHaveAttribute('src', avatarUrl('alice'));
    expect(imageOf('bob')).toBeNull();
    expect(screen.getByTestId('bob')).toHaveTextContent('B');
    expect(search).toHaveBeenCalledTimes(1);
    expect(fetchCallsFor('/arbitrary/THUMBNAIL')).toEqual([]);
  });

  it('stays out of the name of what it sits in', () => {
    mockFetchRoute('/arbitrary/resources/searchsimple', []);
    render(
      <Provider store={createStore()}>
        <button type="button">
          <NameAvatar name="bob" />
          bob
        </button>
      </Provider>
    );
    expect(screen.getByRole('button', { name: 'bob' })).toBeInTheDocument();
  });

  it('loads the image again after this session publishes the avatar', async () => {
    mockFetchRoute('/arbitrary/resources/searchsimple', [{ name: 'alice' }]);
    const store = renderAvatars(['alice']);
    await vi.waitFor(() => expect(imageOf('alice')).not.toBeNull());
    act(() => store.set(avatarVersionsAtom, { alice: 1 }));
    expect(imageOf('alice')).toHaveAttribute('src', avatarUrl('alice', 1));
  });
});

describe('avatar helpers', () => {
  it('encodes the name in the avatar URL', () => {
    expect(avatarUrl('bob smith')).toBe(
      '/arbitrary/THUMBNAIL/bob%20smith/qortal_avatar'
    );
    expect(avatarUrl('bob', 2)).toBe(
      '/arbitrary/THUMBNAIL/bob/qortal_avatar?forceUpdateState=2'
    );
  });

  it('takes a whole first character, emoji included', () => {
    expect(nameInitial('éva')).toBe('É');
    expect(nameInitial('🙂smile')).toBe('🙂');
    expect(nameInitial('')).toBe('');
    // Not a blank for a name that starts with an invisible character.
    expect(nameInitial(`${String.fromCodePoint(0x2800)}alice`)).toBe('A');
    expect(nameInitial(String.fromCodePoint(0x2800))).toBe(
      String.fromCodePoint(0x2800)
    );
  });

  it('shows an avatar full screen when it is clicked', async () => {
    mockFetchRoute('/arbitrary/resources/searchsimple', [{ name: 'alice' }]);
    renderAvatars(['alice', 'bob']);
    const button = await screen.findByRole('button', {
      name: "View alice's avatar",
    });
    // A name without an avatar is only its letter.
    expect(screen.queryAllByRole('button')).toHaveLength(1);
    await userEvent.click(button);
    const viewer = screen.getByRole('dialog', { name: "alice's avatar" });
    expect(
      within(viewer).getByRole('heading', { name: "alice's avatar" })
    ).toBeVisible();
    expect(within(viewer).getByAltText("alice's avatar")).toHaveAttribute(
      'src',
      avatarUrl('alice')
    );
    await userEvent.click(
      within(viewer).getByRole('button', { name: 'Close' })
    );
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('says so when the picture does not load', async () => {
    mockFetchRoute('/arbitrary/resources/searchsimple', [{ name: 'alice' }]);
    renderAvatars(['alice']);
    await userEvent.click(
      await screen.findByRole('button', { name: "View alice's avatar" })
    );
    const viewer = screen.getByRole('dialog', { name: "alice's avatar" });
    expect(
      within(viewer).getByRole('progressbar', { name: 'Loading the picture' })
    ).toBeInTheDocument();
    act(() => {
      within(viewer)
        .getByAltText("alice's avatar")
        .dispatchEvent(new Event('error'));
    });
    expect(within(viewer).getByRole('alert')).toHaveTextContent(
      "The picture couldn't be loaded"
    );
  });

  it('is only a picture where it sits inside another control', async () => {
    mockFetchRoute('/arbitrary/resources/searchsimple', [{ name: 'alice' }]);
    render(
      <Provider store={createStore()}>
        <button type="button">
          <NameAvatar name="alice" viewable={false} />
          alice
        </button>
      </Provider>
    );
    await vi.waitFor(() =>
      expect(document.querySelector('img')).not.toBeNull()
    );
    expect(screen.getAllByRole('button')).toHaveLength(1);
    expect(screen.getByRole('button', { name: 'alice' })).toBeInTheDocument();
  });
});
