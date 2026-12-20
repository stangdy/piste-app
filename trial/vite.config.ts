import { defineConfig } from 'vite'

// A trial of the 3D view, on its own. It is not part of the app and is never published.
export default defineConfig({
  root: 'trial',
  worker: { format: 'es' },
  server: { fs: { allow: ['..'] } },
  build: { outDir: '../dist-trial', emptyOutDir: true },
})
