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
  // Set when the app is served from a subfolder, as on GitHub Pages.
  base: process.env['BASE_PATH'] ?? '/',
  // Resort packs live beside app/, outside Vite's root.
  worker: { format: 'es' },
  server: { fs: { allow: ['..'] } },
  build: { outDir: '../dist', emptyOutDir: true },
  define: { __APP_VERSION__: JSON.stringify(`${pkg.version} (${commit()})`) },
  plugins: [
    VitePWA({
      // A new version waits for a tap, so the app never reloads while in use.
      registerType: 'prompt',
      injectRegister: false,
      workbox: {
        globPatterns: ['**/*.{html,js,css,svg,png,json}'],
        maximumFileSizeToCacheInBytes: 4 * 1024 * 1024,
        // Keeps map tiles that have been looked at. Opening an area offline still
        // needs the planned "Download resort" step.
        runtimeCaching: [
          {
            urlPattern: new RegExp(`^https://(${tileHosts().join('|')})/`),
            handler: 'CacheFirst',
            options: {
              cacheName: 'map-tiles',
              expiration: { maxEntries: 3000, maxAgeSeconds: 180 * 24 * 60 * 60 },
              cacheableResponse: { statuses: [200] },
            },
          },
        ],
        cleanupOutdatedCaches: true,
      },
      manifest: {
        name: 'Piste Map',
        short_name: 'Piste Map',
        description: 'See where you are on the piste map',
        display: 'standalone',
        background_color: '#ffffff',
        theme_color: '#0b3d91',
        icons: [
          { src: 'icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
    }),
  ],
})
