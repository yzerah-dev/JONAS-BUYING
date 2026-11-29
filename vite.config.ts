import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// Version Artifact : un seul fichier JS (tout est ensuite intégré dans la page)
const artifact = !!process.env.VITE_ARTIFACT

export default defineConfig({
  base: './',
  plugins: [react()],
  build: artifact
    ? { rollupOptions: { output: { inlineDynamicImports: true } } }
    : {
        // Seul le « worker » du lecteur PDF (chargé à la demande) dépasse 500 ko
        chunkSizeWarningLimit: 1400,
        rollupOptions: {
          output: {
            // Bibliothèques dans des fichiers à part : mises en cache par le navigateur d'une version à l'autre
            manualChunks(id: string) {
              if (!id.includes('node_modules')) return undefined
              if (/[\\/](react|react-dom|react-router|react-router-dom|scheduler)[\\/]/.test(id)) return 'react'
              if (id.includes('@supabase')) return 'supabase'
              return undefined
            },
          },
        },
      },
})
