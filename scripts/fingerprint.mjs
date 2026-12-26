// Records how a resort's official map looks: node scripts/fingerprint.mjs <resort id>
import { readFileSync, writeFileSync } from 'node:fs'
import { chromium } from '@playwright/test'
import { fingerprint } from '../core/fingerprint.ts'

const id = process.argv[2]
if (!id) throw new Error('usage: npm run fingerprint <resort id>')
const dir = new URL(`../resorts/${id}/`, import.meta.url)
const image = readFileSync(new URL('private/official-map.jpg', dir)).toString('base64')

const browser = await chromium.launch()
const page = await browser.newPage()
const { data, width, height } = await page.evaluate(async (base64) => {
  const picture = await createImageBitmap(await (await fetch(`data:image/jpeg;base64,${base64}`)).blob())
  // The size the app compares at, in app/picture.ts.
  const canvas = new OffscreenCanvas(800, 620)
  const context = canvas.getContext('2d')
  context.imageSmoothingQuality = 'high'
  context.drawImage(picture, 0, 0, 800, 620)
  return { data: [...context.getImageData(0, 0, 800, 620).data], width: picture.width, height: picture.height }
}, image)
await browser.close()

const file = new URL('official-map.json', dir)
const text = readFileSync(file, 'utf8')
writeFileSync(file, text.replace(/"fingerprint": "[^"]*"/, `"fingerprint": "${fingerprint(data, 800, 620)}"`))
console.log(`${id}: fingerprint recorded from a ${width} by ${height} image. Now run: npm run pack ${id}`)
