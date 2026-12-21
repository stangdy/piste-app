// Takes the small pictures used for choosing a map: npm run pictures <resort id>
// Needs a build (npm run build) and a connection, as the real maps come from their own servers.
// The resort's own drawing is left out: it is copyrighted, and must never be in git.
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { chromium } from '@playwright/test'
import { preview } from 'vite'

const id = process.argv[2]
if (!id) throw new Error('usage: npm run pictures <resort id>')
const folder = new URL(`../resorts/${id}/`, import.meta.url)
const pack = JSON.parse(await readFile(new URL('pack.json', folder), 'utf8'))
await mkdir(new URL('pictures/', folder), { recursive: true })

const server = await preview({ preview: { port: 4199, strictPort: true } })
const browser = await chromium.launch({ args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] })
const page = await browser.newPage({ viewport: { width: 360, height: 800 }, serviceWorkers: 'block' })
await page.goto(server.resolvedUrls.local[0])
// First visit: choose this resort in the set-up, and skip the rest.
const setup = page.locator('#setup')
await setup.waitFor({ timeout: 20_000 })
await setup.getByRole('button', { name: 'Next' }).click()
await setup.getByRole('button', { name: pack.name }).click()
for (let screen = 0; screen < 3; screen++) await setup.getByRole('button', { name: 'Next' }).click()
await setup.getByRole('button', { name: /^Later/ }).click()
await setup.getByRole('button', { name: 'Done' }).click()
await page.waitForSelector('#piste-map[data-ready]', { timeout: 60_000 })
for (const map of ['piste', ...pack.baseMaps.map((base) => base.id)]) {
  const tile = map === 'piste' ? 'Piste map' : pack.baseMaps.find((base) => base.id === map).name
  await page.locator('#open-maps').click()
  await page.locator('#map-tiles').getByRole('button', { name: tile }).click()
  await page.waitForTimeout(5000)
  const shot = await page.screenshot({ clip: { x: 20, y: 250, width: 260, height: 130 }, style: '#controls, #top, #side, .inset { visibility: hidden !important }' })
  const bytes = await page.evaluate(async (data) => {
    const picture = await createImageBitmap(await (await fetch(`data:image/png;base64,${data}`)).blob())
    const canvas = new OffscreenCanvas(picture.width, picture.height)
    canvas.getContext('2d').drawImage(picture, 0, 0)
    return [...new Uint8Array(await (await canvas.convertToBlob({ type: 'image/webp', quality: 0.75 })).arrayBuffer())]
  }, shot.toString('base64'))
  await writeFile(new URL(`pictures/${map}.webp`, folder), Uint8Array.from(bytes))
  console.log(`${map}.webp: ${Math.round(bytes.length / 1024)} KB`)
}
await browser.close()
await server.close()
