import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Mode « preview » : l'API tourne dans le navigateur (PGlite + Hono) sur des données FICTIVES, pour l'aperçu et les tests e2e.
export default defineConfig(({ mode }) => ({
  plugins: [react()],
  base: mode === 'preview' ? './' : '/',
  define: { __PILOT_PREVIEW__: JSON.stringify(mode === 'preview') },
  optimizeDeps: { exclude: ['@electric-sql/pglite'] },
  server: { port: 5173, proxy: { '/api': 'http://127.0.0.1:8080' } },
  build: { target: 'es2022', chunkSizeWarningLimit: 2000, assetsInlineLimit: 0 },
  worker: { format: 'es' },
}));
