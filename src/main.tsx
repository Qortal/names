import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './hub-theme/fonts.css';
import './index.css';
import './i18n/i18n.ts';
import { HubThemeProvider } from './hub-theme';
import { themeConfig, THEME_STORAGE_KEY } from './theme/hubThemeConfig';
import { Routes } from './Routes.tsx';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <HubThemeProvider storageKey={THEME_STORAGE_KEY} config={themeConfig}>
      <Routes />
    </HubThemeProvider>
  </StrictMode>
);
