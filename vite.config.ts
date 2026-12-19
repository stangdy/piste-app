import { execFileSync } from 'node:child_process'
import { defineConfig } from 'vite'
import pkg from './package.json' with { type: 'json' }

function commit(): string {
  try {
    return execFileSync('git', ['rev-parse', '--short', 'HEAD'], { encoding: 'utf8' }).trim()
  } catch {
    return 'dev'
  }
}

export default defineConfig({
  root: 'app',
  // Set when the app is served from a subfolder, as on GitHub Pages.
  base: process.env['BASE_PATH'] ?? '/',
  build: { outDir: '../dist', emptyOutDir: true },
  define: { __APP_VERSION__: JSON.stringify(`${pkg.version} (${commit()})`) },
})
