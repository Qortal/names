import { act, render, screen } from '@testing-library/react';
import { getContrastRatio, useTheme } from '@mui/material/styles';
import type { CSSObject, Theme } from '@mui/material/styles';
import { afterEach, describe, expect, it } from 'vitest';
import indexHtml from '../../index.html?raw';
import {
  createAppTheme,
  HOST_MODE_KEY,
  HubThemeProvider,
  hostModeFromMessage,
  readHostMode,
  readStoredUiTheme,
  resetHostModeForTests,
  UI_THEME_IDS,
} from '../hub-theme';
import { themeConfig, THEME_STORAGE_KEY } from './hubThemeConfig';

type QdnWindow = Window & { _qdnTheme?: string };

function setUrl(search: string) {
  window.history.replaceState(null, '', `/${search}`);
}

afterEach(() => {
  resetHostModeForTests();
  Reflect.deleteProperty(window, '_qdnTheme');
  setUrl('');
});

describe("Hub's light/dark mode", () => {
  it("takes the URL's theme first and remembers it", () => {
    (window as QdnWindow)._qdnTheme = 'dark';
    setUrl('?theme=light');
    expect(readHostMode()).toBe('light');
    expect(window.localStorage.getItem(HOST_MODE_KEY)).toBe('light');
  });

  it('prefers the remembered mode to what Core injects after a reload', () => {
    window.localStorage.setItem(HOST_MODE_KEY, 'dark');
    (window as QdnWindow)._qdnTheme = 'light';
    expect(readHostMode()).toBe('dark');
  });

  it('falls back to the injected mode, then to dark', () => {
    (window as QdnWindow)._qdnTheme = 'light';
    expect(readHostMode()).toBe('light');
    Reflect.deleteProperty(window, '_qdnTheme');
    expect(readHostMode()).toBe('dark');
  });

  it("reads only Hub's THEME_CHANGED messages", () => {
    expect(
      hostModeFromMessage({ action: 'THEME_CHANGED', theme: 'light' })
    ).toBe('light');
    expect(
      hostModeFromMessage({ action: 'THEME_CHANGED', theme: 'blue' })
    ).toBe(null);
    expect(hostModeFromMessage({ action: 'NAVIGATE_TO_PATH' })).toBe(null);
    expect(hostModeFromMessage('THEME_CHANGED')).toBe(null);
  });
});

describe('theme choice', () => {
  it('defaults to Hub 3.0 and ignores unknown stored values', () => {
    expect(readStoredUiTheme(THEME_STORAGE_KEY)).toBe('hub30');
    window.localStorage.setItem(THEME_STORAGE_KEY, '"neon"');
    expect(readStoredUiTheme(THEME_STORAGE_KEY)).toBe('hub30');
    window.localStorage.setItem(THEME_STORAGE_KEY, '"hub20"');
    expect(readStoredUiTheme(THEME_STORAGE_KEY)).toBe('hub20');
  });

  it('builds all four themes in both modes', () => {
    for (const id of UI_THEME_IDS) {
      for (const mode of ['light', 'dark'] as const) {
        const theme = createAppTheme(id, mode, themeConfig);
        expect(theme.hub.id).toBe(id);
      }
    }
    expect(createAppTheme('black', 'light', themeConfig).palette.mode).toBe(
      'dark'
    );
    expect(createAppTheme('white', 'dark', themeConfig).palette.mode).toBe(
      'light'
    );
  });

  it("keeps today's Names colours as Hub 2.0", () => {
    const dark = createAppTheme('hub20', 'dark', themeConfig);
    expect(dark.palette.primary.main).toBe('rgb(100, 155, 240)');
    expect(dark.palette.background.default).toBe('rgb(49, 51, 56)');
    const light = createAppTheme('hub20', 'light', themeConfig);
    expect(light.palette.primary.main).toBe('rgb(63, 81, 181)');
    expect(light.palette.background.default).toBe('rgba(250, 250, 250, 1)');
  });

  it('boots with the same keys and Hub 2.0 colours as the app', () => {
    expect(indexHtml).toContain(`var STORAGE_KEY = '${THEME_STORAGE_KEY}';`);
    expect(indexHtml).toContain(`var HOST_MODE_KEY = '${HOST_MODE_KEY}';`);
    const { light, dark } = themeConfig.hub20.bootBackground;
    expect(indexHtml).toContain(
      `var HUB20 = { light: '${light}', dark: '${dark}' };`
    );
  });
});

function ShownMode() {
  return <span>{useTheme().palette.mode}</span>;
}

/** The text colour the Button override gives one variant and colour. */
function buttonText(
  theme: Theme,
  variant: 'text' | 'outlined',
  color: 'primary' | 'error'
): string {
  const root = theme.components?.MuiButton?.styleOverrides?.root;
  const style = (
    typeof root === 'function'
      ? root({ ownerState: { variant, color }, theme } as never)
      : {}
  ) as CSSObject;
  return (style.color as string | undefined) ?? theme.palette[color].main;
}

describe('Hub 2.0 text contrast', () => {
  for (const mode of ['dark', 'light'] as const) {
    it(`reads at 4.5:1 on filled buttons (${mode})`, () => {
      const theme = createAppTheme('hub20', mode, themeConfig);
      for (const color of [
        'primary',
        'secondary',
        'error',
        'warning',
      ] as const) {
        const { main, contrastText } = theme.palette[color];
        expect(getContrastRatio(main, contrastText)).toBeGreaterThanOrEqual(
          4.5
        );
      }
    });

    it(`reads at 4.5:1 on outlined primary buttons (${mode})`, () => {
      const theme = createAppTheme('hub20', mode, themeConfig);
      const paper = theme.palette.background.paper;
      for (const variant of ['text', 'outlined'] as const) {
        expect(
          getContrastRatio(buttonText(theme, variant, 'primary'), paper)
        ).toBeGreaterThanOrEqual(4.5);
      }
    });
  }
});

describe('HubThemeProvider', () => {
  it("follows Hub's light/dark switch while open", () => {
    (window as QdnWindow)._qdnTheme = 'dark';
    render(
      <HubThemeProvider storageKey={THEME_STORAGE_KEY} config={themeConfig}>
        <ShownMode />
      </HubThemeProvider>
    );
    expect(screen.getByText('dark')).toBeInTheDocument();
    act(() => {
      window.dispatchEvent(
        new MessageEvent('message', {
          data: { action: 'THEME_CHANGED', theme: 'light' },
        })
      );
    });
    expect(screen.getByText('light')).toBeInTheDocument();
    expect(document.documentElement.getAttribute('data-theme')).toBe('light');
    expect(window.localStorage.getItem(HOST_MODE_KEY)).toBe('light');
  });
});
