import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import pkg from './package.json' with { type: 'json' };

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  base: '',
  define: {
    // Shown in Settings > About.
    __APP_VERSION__: JSON.stringify(pkg.version),
  },
  resolve: {
    alias: [
      // qapp-core 1.0.41 imports an icon that MUI 9 no longer has.
      {
        find: /^@mui\/icons-material\/ErrorOutline$/,
        replacement: '@mui/icons-material/ErrorOutlineOutlined',
      },
    ],
  },
  server: {
    host: '0.0.0.0',
    port: 5174,
  },
  optimizeDeps: {
    include: ['@mui/material', '@mui/styled-engine', '@mui/system'],
  },
  test: {
    environment: 'jsdom',
    setupFiles: ['./src/test/setup.ts'],
    include: ['src/**/*.test.{ts,tsx}'],
    css: false,
  },
});
