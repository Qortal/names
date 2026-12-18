import type { AppThemeConfig } from '../hub-theme';
import { darkThemeOptions, lightThemeOptions } from '../styles/theme/theme';

/** localStorage key for the chosen theme (a JSON string such as "hub30"). */
export const THEME_STORAGE_KEY = 'names-ui-theme';

export const themeConfig: AppThemeConfig = {
  hub20: {
    description: 'The original Names look',
    swatches: ['#313338', '#3e4044', '#649bf0', '#fafafa'],
    bootBackground: { light: '#fafafa', dark: '#313338' },
  },
  hub20Options: (mode) =>
    mode === 'dark' ? darkThemeOptions : lightThemeOptions,
};
