import { render, screen, within } from '@testing-library/react';
import { useGlobal } from 'qapp-core';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import '../../i18n/i18n';
import { HubThemeProvider } from '../../hub-theme';
import { makeGlobalMock } from '../../test/qappCoreMock';
import { themeConfig, THEME_STORAGE_KEY } from '../../theme/hubThemeConfig';
import { BottomNav } from './BottomNav';
import { NavRail } from './NavRail';

vi.mock('qapp-core', () =>
  import('../../test/qappCoreMock').then((m) => m.qappCoreModuleMock())
);

function renderNav(nav: 'rail' | 'bottom', address: string) {
  vi.mocked(useGlobal).mockReturnValue(
    makeGlobalMock({ address }) as unknown as ReturnType<typeof useGlobal>
  );
  render(
    <HubThemeProvider storageKey={THEME_STORAGE_KEY} config={themeConfig}>
      <MemoryRouter initialEntries={['/settings']}>
        {nav === 'rail' ? <NavRail /> : <BottomNav />}
      </MemoryRouter>
    </HubThemeProvider>
  );
  return within(screen.getByRole('navigation', { name: 'Navigation' }))
    .getAllByRole('button')
    .map((button) => button.getAttribute('aria-label'));
}

describe('the navigation', () => {
  it.each(['rail', 'bottom'] as const)(
    "(%s) leaves Settings to the account card's own button",
    (nav) => {
      expect(renderNav(nav, 'QTestAddress')).toEqual([
        'My names',
        'Names for sale',
        'Find a name',
      ]);
    }
  );

  it.each(['rail', 'bottom'] as const)(
    '(%s) lists Settings without an account, as there is no card then',
    (nav) => {
      expect(renderNav(nav, '')).toEqual([
        'My names',
        'Names for sale',
        'Find a name',
        'Settings',
      ]);
    }
  );
});

describe("the rail's logo", () => {
  afterEach(() => vi.unstubAllGlobals());

  it('sits beside the name, which is read out for both', () => {
    renderNav('rail', 'QTestAddress');
    const logo = screen.getByText('Names').parentElement?.querySelector('img');
    expect(logo?.getAttribute('src')).toContain('names-logo');
    // Decorative: the name is written next to it.
    expect(logo).toHaveAttribute('alt', '');
  });

  it('carries the name itself where the rail shows only icons', () => {
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: query.includes('max-width:899'),
      media: query,
      addEventListener: () => {},
      removeEventListener: () => {},
    }));
    renderNav('rail', 'QTestAddress');
    expect(screen.queryByText('Names')).toBeNull();
    expect(screen.getByRole('img', { name: 'Names' })).toBeInTheDocument();
  });
});
