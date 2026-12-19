// Renders app/public/icon.svg to the PNG sizes phones need. Run after changing the SVG.
import { readFileSync } from 'node:fs'
import { chromium } from '@playwright/test'

const dir = new URL('../app/public/', import.meta.url)
const svg = readFileSync(new URL('icon.svg', dir), 'utf8')
const sizes = { 'icon-192.png': 192, 'icon-512.png': 512, 'apple-touch-icon.png': 180 }

const browser = await chromium.launch()
for (const [name, size] of Object.entries(sizes)) {
  const page = await browser.newPage({ viewport: { width: size, height: size } })
  await page.setContent(`<style>body{margin:0}svg{display:block;width:100vw}</style>${svg}`)
  await page.screenshot({ path: new URL(name, dir).pathname.replaceAll('%20', ' ') })
}
await browser.close()
