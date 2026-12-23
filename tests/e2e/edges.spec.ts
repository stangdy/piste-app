import { expect, type Page } from '@playwright/test'
import { test } from './server'

/** What the piste map shows beyond the ground it draws (its background, in piste-map.ts). Snow in the light can come close, so a little always matches. */
const BEYOND = [0xee, 0xf2, 0xf6]

/** How much of the middle of the screen (the half across and down that is held on the map) is the colour of nothing at all. */
async function emptyShare(page: Page): Promise<number> {
  const panel = (await page.locator('#sheet').boundingBox())!
  const { width, height } = page.viewportSize()!
  const top = height / 4
  const shot = (await page.screenshot({ scale: 'css', clip: { x: width / 4, y: top, width: width / 2, height: Math.min(height * 0.75, panel.y) - top } })).toString('base64')
  return page.evaluate(async ([shot, [r, g, b]]) => {
    const image = new Image()
    image.src = `data:image/png;base64,${shot}`
    await image.decode()
    const canvas = Object.assign(document.createElement('canvas'), { width: image.width, height: image.height })
    const context = canvas.getContext('2d')!
    context.drawImage(image, 0, 0)
    const { data } = context.getImageData(0, 0, image.width, image.height)
    let empty = 0
    // Every fourth pixel across and down is plenty.
    for (let i = 0; i < data.length; i += 16) {
      if (Math.abs(data[i]! - r!) < 3 && Math.abs(data[i + 1]! - g!) < 3 && Math.abs(data[i + 2]! - b!) < 3) empty++
    }
    return empty / (data.length / 16)
  }, [shot, BEYOND] as const)
}

async function pull(page: Page, dx: number, dy: number, times = 4) {
  const { width, height } = page.viewportSize()!
  for (let i = 0; i < times; i++) {
    await page.mouse.move(width / 2, height / 3)
    await page.mouse.down()
    await page.mouse.move(width / 2 + dx, height / 3 + dy, { steps: 6 })
    await page.mouse.up()
  }
  await page.waitForTimeout(1200)
}

test('the map stops at its edges, flat or in 3D', async ({ page, app, browserName }) => {
  test.setTimeout(180_000)
  await page.goto(app.url)
  await page.locator('#setup[open], #piste-map[data-ready]').first().waitFor({ timeout: 20_000 })
  const setup = page.locator('#setup')
  if (await setup.isVisible()) {
    for (let screen = 0; screen < 4; screen++) await setup.getByRole('button', { name: 'Next' }).click()
    await setup.getByRole('button', { name: /^Later/ }).click()
    await setup.getByRole('button', { name: 'Done' }).click()
  }
  await expect(page.locator('#veil')).toHaveCount(0, { timeout: 10_000 })
  const { width, height } = page.viewportSize()!

  // Only Chromium can turn a mouse wheel into a zoom on a phone.
  if (browserName === 'chromium') {
    await page.mouse.move(width / 2, height / 3)
    for (let i = 0; i < 30; i++) await page.mouse.wheel(0, 400)
    await page.waitForTimeout(1200)
    expect(await emptyShare(page)).toBeLessThan(0.05)
  }
  for (const [dx, dy] of [[300, 200], [-300, -200]] as const) {
    await pull(page, dx, dy)
    expect(await emptyShare(page)).toBeLessThan(0.05)
  }
  await page.getByRole('button', { name: '3D' }).click()
  await page.waitForTimeout(2500)
  for (const [dx, dy] of [[0, 300], [-300, 0], [0, -300], [300, 0]] as const) {
    await pull(page, dx, dy)
    expect(await emptyShare(page)).toBeLessThan(0.05)
  }
})
