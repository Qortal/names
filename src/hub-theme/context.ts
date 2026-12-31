import { createContext, useContext } from 'react';
import type { AppThemeConfig } from './mui-theme';
import type { ColorMode, UiThemeId } from './tokens';

export interface HubThemeContextValue {
  uiTheme: UiThemeId;
  setUiTheme: (id: UiThemeId) => void;
  /** The mode actually shown (Black is always dark, White always light). */
  mode: ColorMode;
  /** The light/dark mode Hub asked for. */
  hostMode: ColorMode;
  config: AppThemeConfig;
}

export const HubThemeContext = createContext<HubThemeContextValue | null>(null);

export function useHubTheme(): HubThemeContextValue {
  const value = useContext(HubThemeContext);
  if (!value)
    throw new Error('useHubTheme must be used inside <HubThemeProvider>');
  return value;
}
