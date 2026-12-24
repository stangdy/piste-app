import { expect, type Page } from '@playwright/test'
import { ready, test } from './server'

test.use({ actionTimeout: 15_000, permissions: ['geolocation'], geolocation: { latitude: 45.578098, longitude: 6.897545, accuracy: 8 } })

/** Everything in sight that can be pressed, and runs off the side of the screen. */
const offTheSide = (page: Page) =>
  page.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>('button, input, a, label')]
      .filter((each) => each.checkVisibility({ opacityProperty: true, visibilityProperty: true }))
      .map((each) => ({ name: each.id || each.getAttribute('aria-label') || each.textContent!.trim().slice(0, 30), box: each.getBoundingClientRect() }))
      .filter(({ box }) => box.width > 1 && box.bottom > 0 && box.top < innerHeight && (box.left < -1 || box.right > innerWidth + 1))
      .map(({ name, box }) => `${name}: ${Math.round(box.left)} to ${Math.round(box.right)} of ${innerWidth}`),
  )

test('nothing to press runs off the side, on any screen, with gloves or without', async ({ page, app }, testInfo) => {
  test.setTimeout(240_000)
  await page.goto(app.url)
  await ready(page)
  await expect(page.locator('#here')).toBeVisible()
  // Other phones' lettering is a little wider than this computer's.
  await page.addStyleTag({ content: 'body * { letter-spacing: 0.8px }' })
  const menu = page.locator('#open-about')
  for (const gloves of [false, true]) {
    const look = async (name: string) => {
      await page.waitForTimeout(500)
      await page.screenshot({ path: testInfo.outputPath(`${gloves ? 'gloves ' : ''}${name}.png`) })
      expect.soft(await offTheSide(page), `${name}${gloves ? ', gloves on' : ''}`).toEqual([])
    }
    if (gloves) {
      await menu.click()
      await page.locator('#about .glove').click()
      await page.locator('#about').evaluate((menu) => menu.scrollTo(0, 150))
      await expect(page.locator('#about')).toHaveClass(/scrolled/)
      await look('menu')
      await page.keyboard.press('Escape')
    }
    await look('browse')
    // Nor under the buttons down the side, which is where a label too long for its room goes first.
    const [label, side] = await Promise.all(['#here', '#side'].map((id) => page.locator(id).evaluate((each) => each.getBoundingClientRect().toJSON() as DOMRect)))
    expect.soft(label!.right, `where they are${gloves ? ', gloves on' : ''}`).toBeLessThanOrEqual(side!.left)
    for (const [row, card] of [['open-friends', 'friends'], ['open-difficulty', 'difficulty-card'], ['switch-language', 'languages'], ['open-saved', 'saved-card'], ['open-webcams', 'webcams'], ['open-report', 'report'], ['open-sos', 'sos'], ['open-credits', 'credits'], ['switch-resort', 'resorts']] as const) {
      await menu.click()
      await page.locator(`#${row}`).click()
      await expect(page.locator(`#${card}`)).toBeVisible()
      await look(card)
      await page.keyboard.press('Escape')
      await expect(page.locator(`#${card}`)).toBeHidden()
      if (await page.locator('#about[open]').count()) await page.keyboard.press('Escape')
    }
    // The shortcuts fold away by themselves, so by the bar.
    await page.locator('#go').click()
    // Still open from the first time round.
    if (!gloves) await page.locator('#picker summary', { hasText: 'Lifts' }).click()
    await look('places')
    await page.locator('#picker details[data-kind="lift"] .choice', { hasText: 'Arpettaz' }).click()
    await expect(page.locator('#preview')).toBeVisible()
    await look('route')
    await page.locator('#preview-play').click()
    await expect(page.locator('#banner')).toBeVisible()
    await look('riding, preview')
    await page.locator('#trip-end').click()
    await page.locator('#preview-start').click()
    await expect(page.locator('#trip-clock')).toBeAttached()
    await look('riding')
    await page.locator('#trip-end').click()
    await expect(page.locator('#browse')).toBeVisible()
  }
})
