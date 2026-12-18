import { render, screen } from '@testing-library/react';
import { createStore, Provider } from 'jotai';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import '../i18n/i18n';
import { HubThemeProvider } from '../hub-theme';
import { themeConfig, THEME_STORAGE_KEY } from '../theme/hubThemeConfig';
import { Market } from './Market';

vi.mock('qapp-core', () =>
  import('../test/qappCoreMock').then((m) => m.qappCoreModuleMock())
);

function renderMarket(url: string) {
  render(
    <Provider store={createStore()}>
      <HubThemeProvider storageKey={THEME_STORAGE_KEY} config={themeConfig}>
        <MemoryRouter initialEntries={[url]}>
          <Market />
        </MemoryRouter>
      </HubThemeProvider>
    </Provider>
  );
}

describe('Names for sale', () => {
  it('opens filtered to the name a link points at', () => {
    renderMarket('/market?name=bob%20smith');
    expect(screen.getByPlaceholderText('Filter names')).toHaveValue(
      'bob smith'
    );
  });

  it('opens unfiltered otherwise', () => {
    renderMarket('/market');
    expect(screen.getByPlaceholderText('Filter names')).toHaveValue('');
  });
});
