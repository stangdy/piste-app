import { defineConfig, devices } from '@playwright/test'

export default defineConfig({
  testDir: 'tests/e2e',
  forbidOnly: !!process.env['CI'],
  // GitHub's machines draw maps without a graphics card, at very uneven speeds.
  ...(process.env['CI'] && { timeout: 90_000, expect: { timeout: 15_000 } }),
  projects: [
    { name: 'iphone', use: { ...devices['iPhone 15'] } },
    { name: 'pixel', use: { ...devices['Pixel 7'] } },
    { name: 'small-android', use: { ...devices['Pixel 7'], viewport: { width: 360, height: 640 } } },
  ],
})
