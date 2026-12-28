import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createStore, Provider } from 'jotai';
import { describe, expect, it, vi } from 'vitest';
import '../i18n/i18n';
import { HubThemeProvider } from '../hub-theme';
import {
  namesAtom,
  namesStatusAtom,
  primaryNameAtom,
} from '../state/global/names';
import { themeConfig, THEME_STORAGE_KEY } from '../theme/hubThemeConfig';
import Settings from './Settings';

vi.mock('qapp-core', () =>
  import('../test/qappCoreMock').then((m) => m.qappCoreModuleMock())
);

function renderSettings() {
  const store = createStore();
  store.set(primaryNameAtom, 'alice');
  store.set(namesAtom, [
    { name: 'alice', owner: 'QTestAddress' },
    { name: 'alice2', owner: 'QTestAddress' },
  ]);
  render(
    <Provider store={store}>
      <HubThemeProvider storageKey={THEME_STORAGE_KEY} config={themeConfig}>
        <Settings />
      </HubThemeProvider>
    </Provider>
  );
}

describe('Settings', () => {
  it('shows the account, the version and the four themes', () => {
    renderSettings();
    expect(screen.getByText('alice')).toBeInTheDocument();
    expect(screen.getByText('Names owned: 2')).toBeInTheDocument();
    expect(screen.getByText(`Names ${__APP_VERSION__}`)).toBeInTheDocument();
    const themes = screen.getAllByRole('radio');
    expect(themes).toHaveLength(4);
    expect(screen.getByRole('radio', { name: /Hub 3\.0/ })).toHaveAttribute(
      'aria-checked',
      'true'
    );
  });

  it("doesn't say there are no names before they are read", () => {
    const store = createStore();
    const show = () =>
      render(
        <Provider store={store}>
          <HubThemeProvider storageKey={THEME_STORAGE_KEY} config={themeConfig}>
            <Settings />
          </HubThemeProvider>
        </Provider>
      );
    for (const status of ['idle', 'loading', 'error'] as const) {
      store.set(namesStatusAtom, status);
      const { unmount } = show();
      expect(screen.queryByText('No primary name yet')).toBeNull();
      expect(screen.queryByText(/^Names owned/)).toBeNull();
      expect(screen.getByRole('button', { name: /address/i })).toBeVisible();
      unmount();
    }
    store.set(namesStatusAtom, 'ready');
    show();
    expect(screen.getByText('No primary name yet')).toBeInTheDocument();
    expect(screen.getByText('Names owned: 0')).toBeInTheDocument();
  });

  it('saves the theme picked', async () => {
    renderSettings();
    await userEvent.click(screen.getByRole('radio', { name: /Hub 2\.0/ }));
    expect(window.localStorage.getItem(THEME_STORAGE_KEY)).toBe('"hub20"');
    expect(screen.getByRole('radio', { name: /Hub 2\.0/ })).toHaveAttribute(
      'aria-checked',
      'true'
    );
    expect(document.documentElement.getAttribute('data-ui-theme')).toBe(
      'hub20'
    );
  });
});
