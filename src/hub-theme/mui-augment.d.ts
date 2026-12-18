import '@mui/material/styles';
import type { ChromeTokens, UiThemeId } from './tokens';

export interface HubThemeTokens extends ChromeTokens {
  id: UiThemeId;
}

declare module '@mui/material/styles' {
  interface Theme {
    hub: HubThemeTokens;
  }
  interface ThemeOptions {
    hub?: Partial<HubThemeTokens>;
  }
  interface TypeBackground {
    surface?: string;
    elevated?: string;
  }
}
