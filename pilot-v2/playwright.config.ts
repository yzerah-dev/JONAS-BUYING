/**
 * Tests des écrans, sur le build « aperçu » (API et base de démonstration dans le navigateur, données fictives).
 * Préalable : npm run build:preview
 */
import { defineConfig } from '@playwright/test';

const PORT = 4179;
export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 120_000,
  expect: { timeout: 20_000 },
  fullyParallel: false,
  workers: 2,
  reporter: [['list']],
  use: {
    baseURL: `http://127.0.0.1:${PORT}/`,
    trace: 'off',
    viewport: { width: 1360, height: 860 },
    locale: 'fr-FR',
    timezoneId: 'Europe/Paris',
  },
  webServer: {
    command: `npx vite preview --mode preview --outDir dist-preview --port ${PORT} --strictPort --host 127.0.0.1`,
    url: `http://127.0.0.1:${PORT}/`,
    reuseExistingServer: true,
    timeout: 60_000,
  },
});
