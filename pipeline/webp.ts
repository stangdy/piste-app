import { chromium } from '@playwright/test'
import { encodePng } from './png.ts'

/** A picture as WebP, a tenth of the size of PNG. Chrome is here already for the tests, and it can write it. */
export async function toWebp(width: number, height: number, rgba: Uint8Array, quality: number): Promise<Buffer> {
  const browser = await chromium.launch()
  const page = await browser.newPage()
  await page.route('https://picture.invalid/', (route) => route.fulfill({ contentType: 'image/png', headers: { 'access-control-allow-origin': '*' }, body: encodePng(width, height, rgba) }))
  const base64 = await page.evaluate(async (quality) => {
    const picture = await createImageBitmap(await (await fetch('https://picture.invalid/')).blob())
    const canvas = new OffscreenCanvas(picture.width, picture.height)
    canvas.getContext('2d')!.drawImage(picture, 0, 0)
    const bytes = new Uint8Array(await (await canvas.convertToBlob({ type: 'image/webp', quality })).arrayBuffer())
    let text = ''
    for (let i = 0; i < bytes.length; i += 8192) text += String.fromCharCode(...bytes.subarray(i, i + 8192))
    return btoa(text)
  }, quality)
  await browser.close()
  return Buffer.from(base64, 'base64')
}
