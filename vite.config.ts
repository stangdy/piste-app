import { execFileSync } from 'node:child_process'
import { globSync, readFileSync } from 'node:fs'
import { defineConfig } from 'vite'
import { VitePWA } from 'vite-plugin-pwa'
import type { ResortConfig } from './core/resort.ts'
import pkg from './package.json' with { type: 'json' }

function commit(): string {
  try {
    return execFileSync('git', ['rev-parse', '--short', 'HEAD'], { encoding: 'utf8' }).trim()
  } catch {
    return 'dev'
  }
}

/** Every server the resorts' base maps come from. */
function tileHosts(): string[] {
  const configs = globSync('resorts/*/resort.json').map((file): ResortConfig => JSON.parse(readFileSync(file, 'utf8')))
  const hosts = configs.flatMap((config) => config.baseMaps.map((base) => new URL(base.tiles).host))
  return [...new Set(hosts)].map((host) => host.replaceAll('.', '\\.'))
}

export default defineConfig({
  root: 'app',
  // Settings such as .env.ios sit at the top, beside this file.
  envDir: '..',
  // Set when the app is served from a subfolder, as on GitHub Pages.
  base: process.env['BASE_PATH'] ?? '/',
  // Resort packs live beside app/, outside Vite's root.
  worker: { format: 'es' },
  server: { fs: { allow: ['..'] } },
  build: {
    outDir: '../dist',
    emptyOutDir: true,
    rollupOptions: {
      output: {
        // Kept apart, as they are saved with the maps and not with the app.
        assetFileNames: ({ originalFileNames }) =>
          originalFileNames.some((name) => name.includes('/heights/')) ? 'heights/[hash][extname]' : 'assets/[name]-[hash][extname]',
      },
    },
  },
  define: { __APP_VERSION__: JSON.stringify(`${pkg.version} (${commit()})`) },
  plugins: [
    VitePWA({
      // A new version waits for a tap, so the app never reloads while in use.
      registerType: 'prompt',
      injectRegister: false,
      workbox: {
        globPatterns: ['**/*.{html,js,css,svg,png,webp,bin,json}'],
        globIgnores: ['heights/**'],
        maximumFileSizeToCacheInBytes: 4 * 1024 * 1024,
        // Serves maps saved with the download button, and keeps other tiles that have
        // been looked at. These functions are copied into the service worker as text,
        // so they cannot use anything defined outside themselves.
        runtimeCaching: [
          {
            urlPattern: new RegExp(`^https://(${tileHosts().join('|')})/|^https?://[^?]*/heights/[^/]+\\.png$`),
            handler: 'CacheFirst',
            options: {
              cacheName: 'map-tiles',
              expiration: { maxEntries: 3000, maxAgeSeconds: 180 * 24 * 60 * 60 },
              plugins: [
                {
                  cachedResponseWillBeUsed: async ({ request, cachedResponse }) =>
                    cachedResponse ??
                    (await (await caches.open('offline-maps')).match(request.url, { ignoreVary: true })) ??
                    null,
                  // The download button stores its own copy and marks its requests 'no-store'.
                  cacheWillUpdate: async ({ request, response }) =>
                    response.status === 200 && request.cache !== 'no-store' ? response : null,
                },
              ],
            },
          },
        ],
        cleanupOutdatedCaches: true,
      },
      manifest: {
        name: 'Ma Piste',
        short_name: 'Ma Piste',
        description: 'See where you are on the piste map',
        display: 'standalone',
        background_color: '#ffffff',
        theme_color: '#f2f2f7',
        icons: [
          { src: 'icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
    }),
  ],
})
