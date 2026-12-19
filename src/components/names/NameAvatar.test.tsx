import { act, render, screen } from '@testing-library/react';
import { createStore, Provider } from 'jotai';
import { beforeEach, describe, expect, it, vi } from 'vitest';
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
  });
});
