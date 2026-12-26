import { rm } from 'node:fs/promises'
import { expect, type Page } from '@playwright/test'
import { modestPhone, standInForResort, standInForTiles, test } from './server'

// Part-way up the Arpettaz lift, half-way down La Savonnette, and a place far from any resort.
const ON_LIFT = { latitude: 45.57915, longitude: 6.9102, accuracy: 30 }
const ON_RUN = { latitude: 45.578098, longitude: 6.897545, accuracy: 8 }
const LONDON = { latitude: 51.5, longitude: -0.12, accuracy: 30 }

/** The first time, the app sets up over a few screens: the phone's language, this resort, red runs, no questions, maps later. */
async function chooseResort(page: Page) {
  const setup = page.locator('#setup')
  await expect(setup).toBeVisible({ timeout: 20_000 })
  for (let screen = 0; screen < 4; screen++) await setup.getByRole('button', { name: 'Next' }).click()
  await setup.getByRole('button', { name: /^Later/ }).click()
  await setup.getByRole('button', { name: 'Done' }).click()
  await expect(setup).toBeHidden()
}
async function mapReady(page: Page) {
  await page.locator('#setup[open], #piste-map[data-ready]').first().waitFor({ timeout: 20_000 })
  if (await page.locator('#setup[open]').count()) await chooseResort(page)
  // The start-up cover fades once the map has settled.
  await expect(page.locator('#veil')).toHaveCount(0, { timeout: 10_000 })
  for (const id of ['#piste-map', '#real-map']) {
    await expect(page.locator(id)).toHaveAttribute('data-ready', '', { timeout: 20_000 })
  }
}
/** Where north is on every map when it is the normal way up: to the left, as on the resort's drawing. */
const NORTH = 260
const offlineReady = (page: Page) => expect(page.locator('#offline-ready')).toHaveText('Ready for offline use')

/** Picks a map from the panel behind the layers button. */
async function choose(page: Page, map: 'Piste map' | 'Resort’s drawing' | 'Satellite' | 'Topographic') {
  await page.getByRole('button', { name: 'Choose a map' }).click()
  await page.locator('#map-tiles').getByRole('button', { name: map }).click()
  await expect(page.locator('#maps')).toBeHidden()
}

/** Where a view's position dot is, in pixels from the middle of that view. */
async function dotFromCentre(page: Page, view: string) {
  const dot = (await page.locator(`${view} .position-dot`).boundingBox())!
  const map = (await page.locator(view).boundingBox())!
  return { x: dot.x + dot.width / 2 - map.x - map.width / 2, y: dot.y + dot.height / 2 - map.y - map.height / 2 }
}
async function dotOffset(page: Page, view = '#piste-map'): Promise<number> {
  const { x, y } = await dotFromCentre(page, view)
  return Math.hypot(x, y)
}
/** Waits until something is on the device, as a test can leave sooner than any person would. */
const keptFile = (page: Page, name: string) =>
  expect.poll(() => page.evaluate(async (name) => (await (await caches.open('files')).keys()).some(({ url }) => url.includes(name)), name)).toBe(true)

/** Short screens start with the shortcuts folded away. */
async function unfold(page: Page) {
  const handle = page.getByRole('button', { name: 'Shortcuts' })
  if ((await handle.getAttribute('aria-expanded')) === 'false') await handle.click()
  await expect(page.locator('#shortcuts')).toBeVisible()
}
async function drag(page: Page, dx: number, dy: number) {
  const { width, height } = page.viewportSize()!
  await page.mouse.move(width / 2, height / 2)
  await page.mouse.down()
  await page.mouse.move(width / 2 + dx, height / 2 + dy, { steps: 5 })
  await page.waitForTimeout(200) // so the map does not glide on afterwards
  await page.mouse.up()
}

test('shows the map without errors or overflow', async ({ page, app }, testInfo) => {
  const problems: string[] = []
  page.on('pageerror', (error) => problems.push(error.message))
  page.on('console', (message) => {
    if (message.type() === 'error') problems.push(message.text())
  })
  page.on('response', (response) => {
    if (!response.ok()) problems.push(`${response.status()} ${response.url()}`)
  })

  await page.goto(app.url)
  await mapReady(page)
  await expect(page.locator('#inset')).toHaveCount(0)
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0)
  await expect(page.locator('#map-credit')).toHaveText(/OpenStreetMap.*IGN/)
  await page.locator('#update').evaluate((button) => button.removeAttribute('hidden'))
  await page.screenshot({ path: testInfo.outputPath('piste-map.png') })
  await choose(page, 'Satellite')
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0)
  await page.waitForTimeout(500)
  await page.screenshot({ path: testInfo.outputPath('real-map.png') })

  await page.getByRole('button', { name: 'Menu and SOS' }).click()
  await expect(page.getByRole('heading', { name: 'Ma Piste' })).toBeVisible()
  await expect(page.locator('#connection')).toHaveText('Online')
  await expect(page.locator('#version')).toContainText('Version 0.1.0')
  await page.locator('#open-credits').click()
  await expect(page.locator('#credits')).toContainText(/OpenStreetMap contributors.*Open Database Licence/)
  await expect(page.locator('#credits a[href="https://www.openstreetmap.org/copyright"]')).toBeVisible()
  await expect(page.locator('#credits-osm')).toContainText(/As it was on \d+ \w+ 20\d\d/)
  await expect(page.locator('#credits-ign')).toContainText(/as they were on \d+ \w+ 20\d\d/)
  await page.waitForTimeout(500)
  await page.screenshot({ path: testInfo.outputPath('about.png') })
  await page.locator('#credits').getByRole('button', { name: 'Close' }).click()
  expect(problems).toEqual([])
})

test('opens with the Ma Piste logo, which stays until the map is ready', async ({ page, app }, testInfo) => {
  await page.goto(app.url)
  await mapReady(page)
  await expect(page).toHaveTitle('Ma Piste')
  // Opened again, as a returning skier would: the icon opens out into the logo.
  await page.reload()
  const logo = page.locator('#veil .logo')
  await expect(logo).toBeVisible()
  await expect(logo).toHaveAttribute('aria-label', 'Ma Piste')
  await page.waitForTimeout(1300)
  await page.screenshot({ path: testInfo.outputPath('opening.png') })
  // It lifts only once the map is ready.
  await expect(page.locator('#veil')).toHaveCount(0, { timeout: 10_000 })
  await expect(page.locator('#piste-map')).toHaveAttribute('data-ready', '')
})

test('keeps the controls clear of an iPhone’s clock, on light grey', async ({ page, context, app, browserName }, testInfo) => {
  test.skip(browserName !== 'chromium', 'Only Chromium can pretend to have a notch')
  const devtools = await context.newCDPSession(page)
  await devtools.send('Emulation.setSafeAreaInsetsOverride', { insets: { top: 59, bottom: 34 } })
  await page.goto(app.url)
  await mapReady(page)
  const screen = page.viewportSize()!
  expect(await page.locator('#piste-map').boundingBox()).toEqual({ x: 0, y: 0, ...screen })
  await expect(page.locator('body')).toHaveCSS('background-color', 'rgb(242, 242, 247)')
  for (const id of ['#side', '#open-maps']) {
    expect((await page.locator(id).boundingBox())!.y).toBeGreaterThanOrEqual(59)
  }
  const row = (await page.locator('#go').boundingBox())!
  expect(row.y + row.height).toBeLessThanOrEqual(screen.height - 34)
  await page.screenshot({ path: testInfo.outputPath('notch.png') })
})

test('switches between satellite and topographic', async ({ page, app, tiles }) => {
  await page.goto(app.url)
  await mapReady(page)
  await choose(page, 'Satellite')
  await expect.poll(() => tiles.some((url) => url.includes('ORTHOPHOTOS'))).toBe(true)
  // The topographic map's data comes too, for the place names drawn over the photo.
  await expect.poll(() => tiles.some((url) => url.includes('PLAN.IGN'))).toBe(true)

  await choose(page, 'Topographic')
  await expect(page.locator('#map-tiles').locator('[aria-pressed=true]')).toHaveText('Topographic')
  await expect(page.locator('#real-map')).not.toHaveClass(/inset/)
})

test.describe('position', () => {
  test.use({ permissions: ['geolocation'], geolocation: ON_LIFT })

  test('follows the skier until the map is dragged', async ({ page, context, app }, testInfo) => {
    const locate = page.getByRole('button', { name: 'Follow my position' })
    await page.goto(app.url)
    await mapReady(page)
    await expect(locate).toHaveAttribute('aria-pressed', 'true')
    await expect.poll(() => dotOffset(page)).toBeLessThan(3)
    await page.screenshot({ path: testInfo.outputPath('position.png') })

    await context.setGeolocation({ ...ON_LIFT, longitude: ON_LIFT.longitude + 0.004 })
    await page.waitForTimeout(800)
    await expect.poll(() => dotOffset(page)).toBeLessThan(3)

    await drag(page, 90, 60)
    await expect(locate).toHaveAttribute('aria-pressed', 'false')
    await expect.poll(() => dotOffset(page)).toBeGreaterThan(60)

    await locate.click()
    await expect(locate).toHaveAttribute('aria-pressed', 'true')
    await expect.poll(() => dotOffset(page)).toBeLessThan(3)
  })
})

/** Waits until the map has stopped turning, however slow the machine is. */
async function settled(page: Page) {
  await page.waitForTimeout(600)
  let before = NaN
  await expect.poll(async () => {
    const now = await pointing(page, '#needle')
    const still = now === before
    before = now
    return still
  }, { intervals: [300] }).toBe(true)
}

test.describe('turning the map', () => {
  test.use({ permissions: ['geolocation'], geolocation: ON_LIFT })
  const near = (angle: number, wanted: number) => Math.abs(((angle - wanted + 540) % 360) - 180)

  test('the compass button flips between facing and normal on every map', async ({ page, app }, testInfo) => {
    await addCompass(page)
    await page.goto(app.url)
    await mapReady(page)
    await expect.poll(() => dotOffset(page)).toBeLessThan(3)
    const compass = page.locator('#compass')
    await expect(compass).toHaveAccessibleName('Turn the map the way I face')
    await compass.click()
    await face(page, 120)
    await expect(compass).toHaveAttribute('aria-pressed', 'true')
    // Facing south-east puts north to the back left, and the beam straight up.
    await expect.poll(async () => near(await pointing(page, '#needle'), 240)).toBeLessThan(4)
    expect(near(await pointing(page, '#piste-map .you'), 0)).toBeLessThan(4)
    await expect.poll(() => dotOffset(page)).toBeLessThan(3)
    await page.screenshot({ path: testInfo.outputPath('facing.png') })

    await choose(page, 'Satellite')
    await expect.poll(async () => near(await pointing(page, '#needle'), 240)).toBeLessThan(4)
    await expect.poll(async () => near(await pointing(page, '#real-map .you'), 0)).toBeLessThan(4)
    await choose(page, 'Resort’s drawing')
    await expect(page.locator('#official-map')).toBeVisible()
    await expect.poll(async () => near(await pointing(page, '#needle'), 240)).toBeLessThan(4)
    await page.waitForTimeout(500)
    await page.screenshot({ path: testInfo.outputPath('facing-resort-map.png') })

    await compass.click()
    await expect(compass).toHaveAttribute('aria-pressed', 'false')
    // Every map has the same normal way up, so switching never turns anyone round.
    for (const map of ['Piste map', 'Satellite', 'Topographic', 'Resort’s drawing'] as const) {
      await expect.poll(async () => near(await pointing(page, '#needle'), NORTH)).toBeLessThan(2)
      await choose(page, map)
    }
    await expect.poll(async () => near(await pointing(page, '#needle'), NORTH)).toBeLessThan(2)
  })

  test('two fingers turn the map, but a pinch does not', async ({ page, context, app, browserName }) => {
    test.skip(browserName !== 'chromium', 'Only Chromium can pretend to have fingers')
    // Many turns of the map, each waited for: over twenty seconds with nothing else running.
    test.slow()
    await page.goto(app.url)
    await mapReady(page)
    await expect.poll(() => dotOffset(page)).toBeLessThan(3)
    await page.waitForTimeout(600)
    const { width, height } = page.viewportSize()!
    const devtools = await context.newCDPSession(page)
    const touch = async (angleTo: number, radiusTo: number) => {
      const at = (share: number) => {
        const [angle, radius] = [(angleTo * share * Math.PI) / 180, 60 + (radiusTo - 60) * share]
        return [1, -1].map((side, id) => ({ id, x: width / 2 + side * radius * Math.cos(angle), y: height / 2 + side * radius * Math.sin(angle) }))
      }
      await devtools.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: at(0) })
      for (let i = 1; i <= 12; i++) {
        await devtools.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: at(i / 12) })
        await page.waitForTimeout(20)
      }
      await page.waitForTimeout(200)
      await devtools.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
      await settled(page)
    }
    await touch(6, 110)
    const normal = await pointing(page, '#needle')
    expect(near(normal, NORTH)).toBeLessThan(2)

    await touch(80, 60)
    const turned = await pointing(page, '#needle')
    expect(near(turned, normal)).toBeGreaterThan(40)
    expect(near(turned, normal)).toBeLessThan(90)
    await choose(page, 'Satellite')
    await expect.poll(() => pointing(page, '#needle')).toBe(turned)

    await page.getByRole('button', { name: 'Turn the map back to normal' }).click()
    await expect.poll(() => pointing(page, '#needle')).toBe(normal)

    // And back again, as often as they like.
    const back = page.getByRole('button', { name: 'Turn the map back to how I had it' })
    for (let i = 0; i < 2; i++) {
      await back.click()
      await expect.poll(async () => near(await pointing(page, '#needle'), turned)).toBeLessThan(1)
      await page.getByRole('button', { name: 'Turn the map back to normal' }).click()
      await expect.poll(async () => near(await pointing(page, '#needle'), normal)).toBeLessThan(1)
    }
    // Moved since: the button is for facing the way they look again.
    await expect(back).toBeVisible()
    await page.mouse.move(width / 2, height / 2)
    await page.mouse.down()
    await page.mouse.move(width / 2 + 60, height / 2 + 40, { steps: 6 })
    await page.mouse.up()
    await expect(page.locator('#compass')).toHaveAccessibleName('Turn the map the way I face')
  })
})

test.describe('routes', () => {
  test.use({ permissions: ['geolocation'], geolocation: ON_LIFT })
  async function goTo(page: Page, group: string, name: string) {
    await page.getByRole('button', { name: 'Where to?' }).click()
    // Ready to type, with the shortcuts still there.
    await expect(page.locator('#search')).toBeFocused()
    await expect(page.locator('summary', { hasText: group })).toBeVisible()
    await page.locator('summary', { hasText: group }).click()
    await page.locator('#picker').getByRole('button', { name, exact: true }).click()
  }

  test('lists where they went lately, and closes with Cancel', async ({ page, app }, testInfo) => {
    await page.goto(app.url)
    await mapReady(page)
    await goTo(page, 'Lifts', 'Aiguille')
    await expect(page.locator('#preview-to')).toContainText('Aiguille')
    // Saving is not instant, and a phone isn't reloaded the moment a place is chosen.
    await page.waitForTimeout(1000)
    await page.reload()
    await mapReady(page)
    await page.getByRole('button', { name: 'Where to?' }).click()
    const recents = page.locator('#recents')
    await expect(recents.getByRole('button')).toHaveCount(1)
    await expect(recents.getByRole('button')).toContainText(/Aiguille\s*Lift · [\d.,]+\s(m|km)/)
    await expect(page.locator('#quick').getByRole('button', { name: 'Nearest toilet' })).toBeVisible()
    await page.locator('#search').blur()
    await page.waitForTimeout(500)
    await page.screenshot({ path: testInfo.outputPath('search-sheet.png') })
    await page.getByRole('button', { name: 'Cancel' }).click()
    await expect(page.locator('#picker')).toBeHidden()
    await page.getByRole('button', { name: 'Where to?' }).click()
    await recents.getByRole('button').click()
    await expect(page.locator('#preview-to')).toContainText('Aiguille')
  })

  test('guides the skier, finds a new way after a wrong turn, and ends', async ({ page, context, app }, testInfo) => {
    await page.goto(app.url)
    await mapReady(page)
    await expect(page.locator('#here')).toContainText('Arpettaz lift')
    await page.getByRole('button', { name: 'Where to?' }).click()
    await page.locator('summary', { hasText: 'Lifts' }).click()
    await page.screenshot({ path: testInfo.outputPath('picker.png') })
    await page.locator('#picker').getByRole('button', { name: 'Aiguille', exact: true }).click()

    const preview = page.locator('#preview')
    await expect(page.locator('#preview-to')).toContainText('Aiguille')
    await expect(preview).toContainText(/About \d+\smin/)
    await expect(page.locator('#here')).toBeHidden()
    await page.waitForTimeout(800)
    await page.screenshot({ path: testInfo.outputPath('preview.png') })
    await choose(page, 'Resort’s drawing')
    await expect(page.locator('#official-map')).toBeVisible()
    await page.waitForTimeout(800)
    await page.screenshot({ path: testInfo.outputPath('preview-resort-map.png') })
    // The route is fitted to this map too, so where it starts is clear of the card.
    const [dot, sheet] = [await page.locator('#official-map .position-dot').boundingBox(), await preview.boundingBox()]
    expect(dot!.y + dot!.height).toBeLessThan(sheet!.y)
    await choose(page, 'Piste map')

    // At the resort, a preview is still there to try first.
    await expect(page.getByRole('button', { name: 'Preview', exact: true })).toBeVisible()
    await page.locator('#preview-start').click()
    const banner = page.locator('#banner')
    await expect(preview).toBeHidden()
    await expect(banner).toContainText('Ride Arpettaz')
    await expect(page.locator('#trip')).toContainText(/\d+\smin/)
    // The skier is in the middle but low down, so that more of the way ahead shows.
    await expect.poll(async () => Math.abs((await dotFromCentre(page, '#piste-map')).x)).toBeLessThan(3)
    expect((await dotFromCentre(page, '#piste-map')).y).toBeGreaterThan(70)
    await page.waitForTimeout(800)
    await page.screenshot({ path: testInfo.outputPath('navigation.png') })
    const recentre = page.getByRole('button', { name: 'Re-centre' })
    await expect(recentre).toBeHidden()
    await drag(page, 60, 40)
    await recentre.click()
    await expect(recentre).toBeHidden()
    await expect.poll(async () => Math.abs((await dotFromCentre(page, '#piste-map')).x)).toBeLessThan(3)
    await banner.click()
    await expect(page.locator('#steps-list li').first()).toContainText('Ride Arpettaz')
    await page.screenshot({ path: testInfo.outputPath('steps.png') })
    await page.locator('#steps').getByRole('button', { name: 'Close' }).click()

    // Off down another run: three readings there are a wrong turn.
    for (let i = 0; i < 4; i++) {
      await context.setGeolocation({ ...ON_RUN, latitude: ON_RUN.latitude - i * 0.00002 })
      await page.waitForTimeout(300)
    }
    await expect(page.locator('#notice')).toContainText('new one')
    await expect(banner).toContainText('La Savonnette')

    await page.getByRole('button', { name: 'End' }).click()
    await expect(banner).toBeHidden()
    await expect.poll(async () => Math.abs((await pointing(page, '#needle')) - NORTH)).toBeLessThan(2)
    await expect(page.locator('#here')).toContainText('La Savonnette')
  })

  test('asks before using a run harder than the limit', async ({ page, app }, testInfo) => {
    await page.goto(app.url)
    await mapReady(page)
    await expect(page.locator('#here')).toBeVisible()
    await page.getByRole('button', { name: 'Where to?' }).click()
    await page.locator('#limit').getByText('Blue', { exact: true }).click()
    await page.locator('summary', { hasText: 'passes' }).click()
    // Only harder runs lead there, so it is kept back until asked for.
    const harder = page.locator('#picker').getByRole('button', { name: /^Show places reached by harder runs/ })
    await harder.click()
    await page.locator('#picker').getByRole('button', { name: 'Col de l\'Aiguille', exact: true }).click()
    await expect(page.locator('#picker-problem')).toContainText('without a red run')
    await page.screenshot({ path: testInfo.outputPath('harder.png') })
    await page.getByRole('button', { name: 'Show with a red run' }).click()
    await expect(page.locator('#preview-warning')).toContainText(/^Harder than you chose: /)
    await expect(page.locator('#preview-warning .sign').first()).toBeVisible()
    await page.waitForTimeout(800)
    await page.screenshot({ path: testInfo.outputPath('harder-preview.png') })

    // That was for one trip only.
    await page.getByRole('button', { name: 'Close route' }).click()
    await page.getByRole('button', { name: 'Where to?' }).click()
    await expect(page.locator('#picker-trouble')).toBeHidden()
    await harder.click()
    await page.locator('#picker').getByRole('button', { name: 'Col de l\'Aiguille', exact: true }).click()
    await expect(page.locator('#picker-problem')).toContainText('without a red run')
    await page.locator('#limit').getByText('Red', { exact: true }).click()
    await expect(page.locator('#picker-trouble')).toBeHidden()
    await page.locator('#picker').getByRole('button', { name: 'Col de l\'Aiguille', exact: true }).click()
    await expect(page.locator('#preview')).toBeVisible()
    await expect(page.locator('#preview-warning')).toBeHidden()
  })

  test('can be tried from home', async ({ page, context, app }, testInfo) => {
    test.setTimeout(120_000)
    await context.setGeolocation(LONDON)
    // A preview is only to look at: it never buzzes the phone.
    await page.addInitScript(() => {
      const buzzes = ((window as unknown as { buzzes: number }).buzzes = 0)
      void buzzes
      navigator.vibrate = () => (((window as unknown as { buzzes: number }).buzzes += 1), true)
    })
    await page.goto(app.url)
    await mapReady(page)
    await expect(page.locator('#message')).toContainText('km from')
    await goTo(page, 'Food', 'Les Brevettes')
    await expect(page.locator('#preview')).toContainText('From the Grand Plan lift')
    await expect(page.getByRole('img', { name: 'Destination' }).first()).toBeVisible()
    await expect(page.locator('#preview-start')).toBeHidden()
    await page.getByRole('button', { name: 'Steps' }).click()
    await expect(page.locator('#steps-list')).toContainText('Ride Grand Plan')
    await page.locator('#steps').getByRole('button', { name: 'Close' }).click()

    await page.getByRole('button', { name: 'Preview', exact: true }).click()
    await expect(page.locator('#trip-preview')).toBeVisible()
    await expect(page.locator('#banner')).toContainText('Ride Grand Plan')
    await page.waitForTimeout(4000)
    await page.screenshot({ path: testInfo.outputPath('demo.png') })

    // The map can still be moved by hand, and brought back.
    const { width, height } = page.viewportSize()!
    await page.mouse.move(width / 2, height / 2)
    await page.mouse.down()
    await page.mouse.move(width / 2 - 90, height / 2 + 60, { steps: 6 })
    await page.mouse.up()
    await page.getByRole('button', { name: 'Re-centre' }).click()
    await expect(page.getByRole('button', { name: 'Re-centre' })).toBeHidden()

    // The speed: a button showing it, which opens the speeds.
    const speed = page.locator('#trip-pace')
    await expect(speed).toHaveText('1×')
    await speed.click()
    await page.locator('#pace-pop').getByRole('button', { name: '½×' }).click()
    await expect(speed).toHaveText('½×')
    await expect(page.locator('#pace-pop')).toBeHidden()
    await speed.click()
    await page.screenshot({ path: testInfo.outputPath('speeds.png') })
    await page.locator('#pace-pop').getByRole('button', { name: '8×' }).click()
    await expect(speed).toHaveText('8×')
    await expect(page.locator('#banner')).toContainText('You’ve arrived at Les Brevettes', { timeout: 90_000 })
    expect(await page.evaluate(() => (window as unknown as { buzzes: number }).buzzes)).toBe(0)
    // The pretend position goes, the real one is back, and so is the route, ready to play again.
    await page.getByRole('button', { name: 'Done' }).click()
    await expect(page.locator('#trip-pace')).toBeHidden()
    await expect(page.locator('#here')).toBeHidden()
    await expect(page.locator('#preview')).toBeVisible()
    await expect(page.locator('#preview-to')).toContainText('Les Brevettes')
    await page.waitForTimeout(1500)
    await page.screenshot({ path: testInfo.outputPath('after-preview.png') })
    await page.getByRole('button', { name: 'Preview', exact: true }).click()
    await expect(page.locator('#trip-pace')).toBeVisible()
    await page.getByRole('button', { name: 'End' }).click()
    await expect(page.locator('#preview')).toBeVisible()
    await page.getByRole('button', { name: 'Close route' }).click()
    await expect(page.locator('#preview')).toBeHidden()
    await expect(page.getByRole('img', { name: 'Destination' })).toHaveCount(0)
    await expect(page.locator('#message')).toContainText('km from')
  })
})

/** Presses and holds the map, this far from its middle. */
async function hold(page: Page, dx: number, dy: number) {
  const { width, height } = page.viewportSize()!
  await page.mouse.move(width / 2 + dx, height / 2 + dy)
  await page.mouse.down()
  await page.waitForTimeout(700)
  await page.mouse.up()
}

test.describe('runs and lifts', () => {
  test.use({ permissions: ['geolocation'], geolocation: ON_RUN })

  test('can be tapped to see what they are like', async ({ page, app }, testInfo) => {
    // Without a graphics chip, a busy machine can take seconds over each frame in 3D.
    test.setTimeout(150_000)
    await page.goto(app.url)
    await mapReady(page)
    await expect(page.locator('#here')).toBeVisible()
    await page.waitForTimeout(800)
    const { width, height } = page.viewportSize()!
    const card = page.locator('#line')
    await page.mouse.click(width / 2, height / 2)
    await expect(card).toContainText('La Savonnette')
    await expect(card.locator('#line-kind')).toHaveText('Run')
    await expect(card.locator('#line-kind .sign')).toBeVisible()
    await expect(card).not.toContainText('red run', { ignoreCase: true })
    await expect(card).toContainText('Steepest')
    await expect(card).toContainText('You’re on it')
    await page.waitForTimeout(800)
    await page.screenshot({ path: testInfo.outputPath('run.png') })

    // Leaning back, the run still ends up in the clear above the card.
    await page.getByRole('button', { name: '3D' }).click()
    await page.waitForTimeout(1500)
    await expect.poll(async () => {
      const [dot, top] = [await page.locator('#piste-map .position-dot').boundingBox(), (await card.boundingBox())!.y]
      return dot !== null && dot.y > 0 && dot.y + dot.height < top
    }, { timeout: 60_000 }).toBe(true)
    await page.screenshot({ path: testInfo.outputPath('run-3d.png') })

    // A finger on the chart marks the same spot on the map. The buttons are above it now, so it may be lower in the card.
    await page.locator('#line-chart').scrollIntoViewIfNeeded()
    const chart = (await page.locator('#line-chart').boundingBox())!
    await page.mouse.click(chart.x + chart.width / 2, chart.y + chart.height / 2)
    await expect(page.locator('#line-read')).toContainText('steep')
    await expect(page.locator('#piste-map .spot')).toBeVisible()

    // The card follows from map to map, and from run to route and back.
    await choose(page, 'Satellite')
    await expect(card).toBeVisible()
    await page.locator('#line-go').click()
    await expect(page.locator('#preview-to')).toContainText('La Savonnette')
    await expect(page.locator('.spot')).toHaveCount(0)
    await page.getByRole('button', { name: 'Close route' }).click()
    await expect(card).toBeVisible()
    await page.getByRole('button', { name: 'Close details' }).click()
    await expect(card).toBeHidden()
    await expect(page.locator('#here')).toBeVisible()
  })

  test('give the map back as it was when closed', async ({ page, app }) => {
    await page.goto(app.url)
    await mapReady(page)
    const { width, height } = page.viewportSize()!
    const locate = page.getByRole('button', { name: 'Follow my position' })
    const dot = async () => (await page.locator('#piste-map .position-dot').boundingBox())!
    const card = page.locator('#line')
    await expect(page.locator('#here')).toBeVisible()
    await page.waitForTimeout(800)

    await page.mouse.click(width / 2, height / 2)
    await expect(card).toBeVisible()
    await expect(locate).toHaveAttribute('aria-pressed', 'false')
    await page.waitForTimeout(800)
    await page.getByRole('button', { name: 'Close details' }).click()
    await expect(locate).toHaveAttribute('aria-pressed', 'true')
    await expect.poll(() => dotOffset(page, '#piste-map')).toBeLessThan(3)

    // Off to one side, the dot is only in the same place if the zoom is the same too.
    await page.mouse.move(width / 2, height / 2)
    await page.mouse.down()
    await page.mouse.move(width / 2 - 70, height / 2 + 90, { steps: 8 })
    await page.mouse.up()
    await page.waitForTimeout(1500)
    const before = await dot()
    await page.mouse.click(before.x + before.width / 2, before.y + before.height / 2)
    await expect(card).toBeVisible()
    await page.waitForTimeout(800)
    const framed = await dot()
    expect(Math.hypot(framed.x - before.x, framed.y - before.y)).toBeGreaterThan(10)
    await page.getByRole('button', { name: 'Close details' }).click()
    await expect.poll(async () => {
      const now = await dot()
      return Math.hypot(now.x - before.x, now.y - before.y)
    }).toBeLessThan(2)
  })

  test.describe('on a slow phone', () => {
    test.use({ serviceWorkers: 'block' })

    test('stay in view in 3D, however late the mountain’s shape arrives', async ({ page, app }) => {
      // It waits 20 s on purpose, on top of a slow start: more than the usual time allowed.
      test.slow()
      await page.route('**/heights/**', async (route) => {
        await new Promise((resolve) => setTimeout(resolve, 7500))
        await route.continue().catch(() => {})
      })
      await page.goto(app.url)
      await mapReady(page)
      await expect(page.locator('#here')).toBeVisible()
      await page.waitForTimeout(800)
      const { width, height } = page.viewportSize()!
      await page.mouse.click(width / 2, height / 2)
      await expect(page.locator('#line-title')).toHaveText('La Savonnette')
      await page.getByRole('button', { name: '3D' }).click()
      // Long enough for every level of detail to have come, one after another.
      await page.waitForTimeout(20_000)
      await expect.poll(async () => {
        const [dot, card] = [await page.locator('#piste-map .position-dot').boundingBox(), await page.locator('#line').boundingBox()]
        return dot !== null && dot.y > card!.y * 0.3 && dot.y + dot.height < card!.y
      }, { timeout: 30_000 }).toBe(true)
    })
  })

  test('are not opened by a long press, even while the map follows the skier', async ({ page, context, app }) => {
    await page.goto(app.url)
    await mapReady(page)
    await expect(page.locator('#here')).toBeVisible()
    await page.waitForTimeout(800)
    const { width, height } = page.viewportSize()!
    await page.mouse.move(width / 2, height / 2)
    await page.mouse.down()
    await page.waitForTimeout(150)
    await context.setGeolocation({ ...ON_RUN, latitude: ON_RUN.latitude + 0.0001 })
    await page.waitForTimeout(700)
    await page.mouse.up()
    await expect(page.locator('#pin-card')).toBeVisible()
    await page.waitForTimeout(500)
    await expect(page.locator('#line')).toBeHidden()
  })

  test('are not opened by a long press when the phone is too busy to notice it', async ({ page, app }) => {
    await page.goto(app.url)
    await mapReady(page)
    await expect(page.locator('#here')).toBeVisible()
    await page.waitForTimeout(800)
    const { width, height } = page.viewportSize()!
    await page.mouse.move(width / 2, height / 2)
    await page.mouse.down()
    const busy = page.evaluate(() => {
      const until = performance.now() + 900
      while (performance.now() < until);
    })
    await new Promise((resolve) => setTimeout(resolve, 700))
    await Promise.all([busy, page.mouse.up()])
    await expect(page.locator('#pin-card')).toBeVisible()
    await page.waitForTimeout(500)
    await expect(page.locator('#line')).toBeHidden()
  })

  test('make way for a pin, and a double tap only zooms', async ({ page, app, isMobile }) => {
    await page.goto(app.url)
    await mapReady(page)
    await expect(page.locator('#here')).toBeVisible()
    await page.waitForTimeout(800)
    const { width, height } = page.viewportSize()!
    await page.mouse.dblclick(width / 2, height / 2)
    await page.waitForTimeout(600)
    await expect(page.locator('#line')).toBeHidden()
    // Nor does a double tap with a finger, a little slower.
    if (isMobile) {
      await page.touchscreen.tap(width / 2, height / 2)
      await page.waitForTimeout(150)
      await page.touchscreen.tap(width / 2, height / 2)
      await page.waitForTimeout(800)
      await expect(page.locator('#line')).toBeHidden()
    }
    await page.mouse.click(width / 2, height / 2)
    await expect(page.locator('#line')).toBeVisible()
    await page.waitForTimeout(800)
    await hold(page, 0, -height / 3)
    await expect(page.locator('#pin-card')).toBeVisible()
    await expect(page.locator('#line')).toBeHidden()
  })
})

test.describe('SOS', () => {
  test.use({ permissions: ['geolocation'], geolocation: ON_RUN })

  test('gives the numbers and the real position, even during a preview', async ({ page, context, app }, testInfo) => {
    await page.goto(app.url)
    await mapReady(page)
    await expect(page.locator('#here')).toBeVisible()
    await page.getByRole('button', { name: 'Menu and SOS' }).click()
    await page.waitForTimeout(400)
    await page.screenshot({ path: testInfo.outputPath('menu.png') })
    await page.getByRole('button', { name: 'SOS: get help' }).click()
    await expect(page.locator('#sos-calls a')).toHaveCount(2)
    await expect(page.getByRole('link', { name: 'Call ski patrol' })).toHaveAttribute('href', 'tel:+33479069515')
    await expect(page.getByRole('link', { name: 'Call 112' })).toHaveAttribute('href', 'tel:112')
    await expect(page.locator('#sos-position')).toHaveText(`${ON_RUN.latitude.toFixed(5)}, ${ON_RUN.longitude.toFixed(5)}`)
    await expect(page.locator('#sos-where')).toHaveText('La Savonnette')
    await expect(page.locator('#sos-where .sign')).toHaveCount(1)
    await expect(page.getByRole('link', { name: 'Show my what3words address ›' })).toHaveAttribute('href', `https://what3words.com/${ON_RUN.latitude.toFixed(6)},${ON_RUN.longitude.toFixed(6)}`)
    await page.waitForTimeout(400)
    await page.screenshot({ path: testInfo.outputPath('sos.png') })
    await page.locator('#sos').getByRole('button', { name: 'Close' }).click()

    await context.setGeolocation({ latitude: 51.5, longitude: -0.12, accuracy: 8 })
    await expect(page.locator('#message')).toContainText('km from')
    await page.getByRole('button', { name: 'Where to?' }).click()
    await page.getByRole('button', { name: 'Nearest restaurant' }).click()
    await page.getByRole('button', { name: 'Preview', exact: true }).click()
    await page.getByRole('button', { name: 'Menu and SOS' }).click()
    await page.getByRole('button', { name: 'SOS: get help' }).click()
    await expect(page.locator('#sos-position')).toHaveText('51.50000, -0.12000')
    await expect(page.locator('#sos-where')).toContainText('Away from')
  })
})

test.describe('pins', () => {
  test.use({ permissions: ['geolocation'], geolocation: ON_RUN })
  const card = (page: Page) => page.locator('#pin-card')
  const there = async (page: Page, app: { url: string }, hash = '') => {
    await page.goto(app.url + hash)
    await mapReady(page)
    await expect(page.locator(hash ? '#pin-card' : '#here')).toBeVisible()
    await page.waitForTimeout(700)
  }
  // Where La Savonnette meets Plan Bois.
  const JUNCTION = { latitude: 45.576807, longitude: 6.896631, accuracy: 8 }
  // Further down the same run.
  const BELOW = { latitude: 45.57679, longitude: 6.89699, accuracy: 8 }

  test('can be dropped, saved, found again and removed', async ({ page, app }, testInfo) => {
    await there(page, app)
    // However slowly it is done, dragging the map drops nothing.
    const { width, height } = page.viewportSize()!
    await page.mouse.move(width / 2, height / 2)
    await page.mouse.down()
    for (let i = 1; i <= 6; i++) {
      await page.mouse.move(width / 2 - 15 * i, height / 2)
      await page.waitForTimeout(100)
    }
    await page.mouse.up()
    await expect(card(page)).toBeHidden()
    await page.getByRole('button', { name: 'Follow my position' }).click()
    await page.waitForTimeout(800)

    await hold(page, -68, -41)
    await expect(card(page)).toContainText('La Savonnette')
    await expect(page.locator('#piste-map .pin')).toBeVisible()
    await page.screenshot({ path: testInfo.outputPath('pin.png') })

    await page.getByRole('button', { name: 'Save', exact: true }).click()
    await page.getByRole('button', { name: 'Lunch' }).click()
    await expect(card(page)).toContainText('Lunch')
    await page.getByRole('button', { name: 'Remove pin' }).click()
    await expect(page.locator('#piste-map .pin')).toBeHidden()
    await expect(page.locator('#here')).toBeVisible()

    await page.reload()
    await mapReady(page)
    // The Pin button opens their pins, and Drop a pin.
    const pinButton = page.locator('#drop')
    if (!(await pinButton.isVisible())) await page.getByRole('button', { name: 'Shortcuts' }).click()
    await pinButton.click()
    const pins = page.locator('#pins-pop')
    await expect(pins.getByRole('button', { name: 'Drop a pin' })).toBeVisible()
    await page.waitForTimeout(400)
    await page.screenshot({ path: testInfo.outputPath('pins-pop.png') })
    await pins.getByRole('button', { name: 'Lunch' }).click()
    await expect(pins).toBeHidden()
    await expect(card(page)).toContainText('Lunch')
    await page.getByRole('button', { name: 'Remove pin' }).click()
    await page.getByRole('button', { name: 'Where to?' }).click()
    await page.screenshot({ path: testInfo.outputPath('saved-pins.png') })
    await page.getByRole('button', { name: 'Lunch', exact: true }).click()
    await expect(card(page)).toContainText('Lunch')
    await page.getByRole('button', { name: 'Remove pin' }).click()
    await page.getByRole('button', { name: 'Where to?' }).click()
    await page.getByRole('button', { name: 'Remove Lunch' }).click()
    await page.getByRole('button', { name: 'Yes, remove Lunch' }).click()
    await expect(page.locator('#saved-pins')).toBeHidden()
  })

  test('guides the skier to a pin until they arrive', async ({ page, context, app }, testInfo) => {
    await there(page, app, `#pin=${BELOW.latitude},${BELOW.longitude}&resort=sainte-foy&name=Igloo`)
    await expect(card(page)).toContainText('Igloo')
    expect(new URL(page.url()).hash).toBe('')
    await page.getByRole('button', { name: 'Directions' }).click()
    await expect(page.locator('#preview-to')).toContainText('Igloo')
    // Backing out leads to the pin again.
    await page.getByRole('button', { name: 'Close route' }).click()
    await expect(card(page)).toBeVisible()
    await page.getByRole('button', { name: 'Directions' }).click()
    await page.locator('#preview-start').click()
    await expect(page.locator('#banner')).toContainText('Ski La Savonnette')
    await expect(page.locator('#banner')).toContainText('Then Igloo')
    await context.setGeolocation(BELOW)
    await expect(page.locator('#banner')).toContainText('You’ve arrived at Igloo')
    await page.waitForTimeout(800)
    await page.screenshot({ path: testInfo.outputPath('arrived.png') })
    await page.getByRole('button', { name: 'Done' }).click()
    await expect(page.locator('#piste-map .pin')).toBeHidden()
    await expect(page.locator('#here')).toBeVisible()
  })

  test('can set a home and be taken there in one tap', async ({ page, app }, testInfo) => {
    await there(page, app)
    const house = page.locator('#home')
    await expect(house).toHaveAttribute('aria-label', /^Home: set/)
    await page.getByRole('button', { name: 'Where to?' }).click()
    // Choosing a colour lights up every easier one too.
    const lit = () => page.locator('fieldset label').evaluateAll((labels) => labels.filter((label) => getComputedStyle(label).color === 'rgb(255, 255, 255)').map((label) => label.textContent))
    expect(await lit()).toEqual(['Green', 'Blue', 'Red'])
    await page.locator('#limit').getByText('Green', { exact: true }).click()
    expect(await lit()).toEqual(['Green'])
    await page.locator('#limit').getByText('Red', { exact: true }).click()
    await page.screenshot({ path: testInfo.outputPath('picker.png') })
    await page.getByRole('button', { name: 'Set your home' }).click()
    await expect(page.locator('#aim-card')).toContainText('where you’re staying')
    // Panels slide away, and the map can be moved once they have gone.
    await expect(page.locator('#picker')).toBeHidden()
    const { width, height } = page.viewportSize()!
    await page.mouse.move(width / 2, height / 2)
    await page.mouse.down()
    await page.mouse.move(width / 2 + 60, height / 2 + 40, { steps: 8 })
    await page.mouse.up()
    await page.waitForTimeout(800)
    await page.screenshot({ path: testInfo.outputPath('set-home.png') })
    await page.getByRole('button', { name: 'Set home' }).click()
    await expect(card(page)).toContainText('Home')
    await page.getByRole('button', { name: 'Remove pin' }).click()

    // It is still there next time, on the map itself.
    await page.reload()
    await mapReady(page)
    await expect(page.locator('#here')).toBeVisible()
    await expect(house).toHaveAttribute('aria-label', /^Home: take me there/)
    await unfold(page)
    await page.screenshot({ path: testInfo.outputPath('house.png') })
    await house.click()
    await expect(page.locator('#preview-to')).toContainText('Home')
    await page.waitForTimeout(800)
    await page.screenshot({ path: testInfo.outputPath('home-route.png') })
    await page.getByRole('button', { name: 'Close route' }).click()
    await expect(page.locator('#here')).toBeVisible()
    await expect(card(page)).toBeHidden()

    await page.getByRole('button', { name: 'Where to?' }).click()
    await page.getByRole('button', { name: 'Remove Home' }).click()
    await page.getByRole('button', { name: 'Yes, remove Home' }).click()
    await expect(page.getByRole('button', { name: 'Set your home' })).toBeVisible()
    await page.locator('#picker').getByRole('button', { name: 'Close' }).click()
    await expect(house).toHaveAttribute('aria-label', /^Home: set/)
  })

  test('can find the nearest toilet and restaurant', async ({ page, context, app }, testInfo) => {
    await there(page, app)
    for (const [button, kind] of [['Nearest toilet', /Toilet/], ['Nearest restaurant', /\S/]] as const) {
      await page.getByRole('button', { name: 'Where to?' }).click()
      await page.getByRole('button', { name: button }).click()
      await expect(page.locator('#preview-to')).toContainText(kind)
      await page.waitForTimeout(600)
      await page.screenshot({ path: testInfo.outputPath(`${button.split(' ')[1]}.png`) })
      await page.getByRole('button', { name: 'Close route' }).click()
    }
    await context.setGeolocation({ latitude: 45.57942, longitude: 6.90441, accuracy: 8 })
    await page.waitForTimeout(800)
    await page.getByRole('button', { name: 'Where to?' }).click()
    await page.getByRole('button', { name: 'Nearest toilet' }).click()
    await expect(page.locator('#picker-problem')).toContainText('You’re already there: Toilettes Grand Plan')
  })

  test('works on the resort’s drawing, and asks when it isn’t sure', async ({ page, context, app }, testInfo) => {
    await context.setGeolocation(JUNCTION)
    await there(page, app)
    await choose(page, 'Resort’s drawing')
    await expect(page.locator('#official-map')).toBeVisible()
    await page.waitForTimeout(700)
    await hold(page, 0, 0)
    for (const run of ['La Savonnette', 'Plan Bois']) await expect(card(page)).toContainText(run)
    const choices = page.locator('#pin-choices button')
    await expect(choices.nth(1)).toBeVisible()
    await choices.nth(1).click()
    await expect(card(page).locator('.card-title')).toHaveText((await choices.nth(1).textContent())!)
    await page.screenshot({ path: testInfo.outputPath('pin-resort-map.png') })
  })

  test('are shared as a link, and turned down when from elsewhere', async ({ page, app }) => {
    await page.addInitScript(() => {
      Object.defineProperty(navigator, 'share', { value: async (data: object) => void Object.assign(window, { shared: data }) })
    })
    await there(page, app)
    await hold(page, -68, -41)
    await page.getByRole('button', { name: 'Share' }).click()
    const { url } = await page.evaluate(() => (window as unknown as { shared: { url: string } }).shared)
    expect(url).toContain(`${app.url}#pin=45.5`)
    await page.getByRole('button', { name: 'Remove pin' }).click()

    await page.getByRole('button', { name: 'Where to?' }).click()
    await page.locator('summary', { hasText: 'pin link' }).click()
    await page.locator('#pasted').fill('https://example.test/#pin=45.5,6.9&resort=elsewhere')
    await page.getByRole('button', { name: 'Open' }).click()
    await expect(page.locator('#picker-problem')).toContainText('That pin isn’t in')
    await page.locator('#pasted').fill(`Meet here ${url}`)
    await page.getByRole('button', { name: 'Open' }).click()
    await expect(card(page)).toContainText('La Savonnette')
  })
})

test.describe('glove mode', () => {
  test.use({ permissions: ['geolocation'], geolocation: ON_RUN })

  test('has fewer, bigger buttons, and is remembered', async ({ page, app }, testInfo) => {
    await page.goto(app.url)
    await mapReady(page)
    await expect(page.locator('#compass')).toBeVisible()
    await page.getByRole('button', { name: 'Menu and SOS' }).click()
    await page.locator('#about').getByLabel('Glove mode').check()
    await page.locator('#about').getByRole('button', { name: 'Close' }).click()
    await page.reload()
    await mapReady(page)
    await expect(page.locator('#drop')).toBeVisible()
    await expect(page.locator('#compass')).toBeHidden()
    const big = async () => {
      // Measured all at once, and again until what glove mode hides has faded out.
      await expect
        .poll(() =>
          page.evaluate(() =>
            [...document.querySelectorAll('button')]
              .filter((button) => button.checkVisibility({ opacityProperty: true, visibilityProperty: true }))
              .map((button) => [button.id || button.textContent, Math.round(Math.min(button.getBoundingClientRect().width, button.getBoundingClientRect().height))] as const)
              .filter(([, size]) => size < 68),
          ),
        )
        .toEqual([])
      expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0)
    }
    await big()
    await page.screenshot({ path: testInfo.outputPath('gloves.png') })

    await page.locator('#drop').click()
    await page.locator('#drop-pin').click()
    await big()
    await drag(page, -60, 60)
    await page.getByRole('button', { name: 'Set pin' }).click()
    await expect(page.locator('#pin-card')).toBeVisible()
    await big()
    await page.getByRole('button', { name: 'Directions' }).click()
    await big()
    await page.locator('#preview-start').click()
    await big()
    await page.waitForTimeout(800)
    await page.screenshot({ path: testInfo.outputPath('gloves-navigation.png') })
  })
})

test.describe('3D', () => {
  test.use({ permissions: ['geolocation'], geolocation: ON_RUN })

  test('leans the app map and the real map back, but not the resort’s drawing', async ({ page, app }, testInfo) => {
    // Drawing three maps in 3D without a graphics chip takes most of a minute and a half.
    test.setTimeout(240_000)
    const heights: string[] = []
    page.on('request', (request) => {
      if (request.url().includes('/heights/')) heights.push(request.url())
    })
    const problems: string[] = []
    page.on('pageerror', (error) => problems.push(error.message))
    await page.goto(app.url)
    await mapReady(page)
    const button = page.getByRole('button', { name: '3D' })
    // The app's map shades the mountains past its drawn ground even when flat, so the heights come early.
    await expect.poll(() => heights.length).toBeGreaterThan(0)
    await button.click()
    await page.waitForTimeout(1500)
    await expect.poll(() => dotOffset(page, '#piste-map'), { timeout: 45_000 }).toBeLessThan(4)
    await page.screenshot({ path: testInfo.outputPath('3d-app.png') })
    await choose(page, 'Satellite')
    await expect(button).toHaveAttribute('aria-pressed', 'true')
    await expect.poll(() => heights.length).toBeGreaterThan(0)
    await page.waitForTimeout(1500)
    await expect.poll(() => dotOffset(page, '#real-map'), { timeout: 45_000 }).toBeLessThan(4)
    await page.screenshot({ path: testInfo.outputPath('3d.png') })
    await choose(page, 'Topographic')
    await page.waitForTimeout(800)
    await page.screenshot({ path: testInfo.outputPath('3d-topo.png') })

    await choose(page, 'Resort’s drawing')
    await expect(page.locator('#official-map')).toBeVisible()
    await expect(button).toBeHidden()
    await expect.poll(() => dotOffset(page, '#official-map'), { timeout: 45_000 }).toBeLessThan(3)
    expect(problems).toEqual([])
  })

  test.describe('behind a ridge', () => {
    // A hollow with a ridge to its south-east, found in the resort's heights: facing north-west, the camera looks over the ridge.
    test.use({ geolocation: { latitude: 45.57265, longitude: 6.90539, accuracy: 8 } })

    test('fades you and your friends while a mountain hides you, and only then', async ({ page, app }, testInfo) => {
      test.setTimeout(240_000)
      await addCompass(page)
      // A friend a few steps away, behind the same ridge.
      await page.route('**/api/friends/*', (route) => route.fulfill({ json: { now: Date.now(), friends: [{ id: 'a1a1a1a1a1a1', name: 'Alex', at: { lat: 45.57268, lon: 6.90542 }, time: Date.now() - 60_000 }] } }))
      await page.goto(app.url)
      await mapReady(page)
      await page.getByRole('button', { name: 'Menu and SOS' }).filter({ visible: true }).click()
      await page.getByRole('button', { name: 'Friends' }).click()
      await page.getByLabel('Your name').fill('Sam')
      await page.getByRole('button', { name: 'Start a group' }).click()
      await expect(page.locator('#friends-list')).toContainText('Alex')
      await page.locator('#friends .grab').click()
      const markers = [page.locator('#piste-map .you'), page.locator('#piste-map .puck'), page.locator('#piste-map .friend')]
      for (const each of markers) await expect(each).toHaveCSS('opacity', '1')
      await page.getByRole('button', { name: '3D' }).click()
      await page.locator('#compass').click()
      // Again and again, as a compass does: a busy phone may not be listening the first time.
      await expect.poll(async () => (await face(page, 320), markers[0]!.getAttribute('class')), { timeout: 60_000 }).toMatch(/maplibregl-marker-covered/)
      for (const each of markers) {
        await expect(each).toHaveClass(/maplibregl-marker-covered/, { timeout: 45_000 })
        await expect(each).toHaveCSS('opacity', '0.25')
      }
      await page.screenshot({ path: testInfo.outputPath('behind-ridge.png') })
      // Facing the other way, nothing stands between them.
      await expect.poll(async () => (await face(page, 140), markers[0]!.getAttribute('class')), { timeout: 60_000 }).not.toMatch(/maplibregl-marker-covered/)
      for (const each of markers) {
        await expect(each).not.toHaveClass(/maplibregl-marker-covered/, { timeout: 45_000 })
        await expect(each).toHaveCSS('opacity', '1')
      }
    })
  })
})

test.describe('where you are', () => {
  test.use({ permissions: ['geolocation'], geolocation: ON_LIFT })

  test('says which run or lift, until it is put away, and then once it is another', async ({ page, context, app }, testInfo) => {
    await page.goto(app.url)
    await mapReady(page)
    const card = page.locator('#here')
    await expect(card).toContainText('You’re on Arpettaz lift')
    await page.waitForTimeout(800)
    await page.screenshot({ path: testInfo.outputPath('on-a-lift.png') })

    await context.setGeolocation(ON_RUN)
    await expect(page.locator('#here-name')).toHaveText('You’re on La Savonnette')
    await expect(page.locator('#here-name .sign')).toHaveCount(1)
    await page.waitForTimeout(800)
    await page.screenshot({ path: testInfo.outputPath('on-a-run.png') })
    await choose(page, 'Satellite')
    await page.waitForTimeout(800)
    await page.screenshot({ path: testInfo.outputPath('on-a-run-real-map.png') })

    // Tapped, it opens the run, which says how far is left and which lift is next.
    await page.locator('#here-open').click()
    await expect(page.locator('#line-title')).toHaveText('La Savonnette')
    await expect(page.locator('#line')).toContainText('Nearest lift: Grand Plan')
    await expect(card).toBeHidden()
    await page.locator('#line-close').click()
    await expect(card).toBeVisible()

    // Put away, it stays away on this run, and comes back on another place.
    await page.locator('#here-close').click()
    await expect(card).toBeHidden()
    await context.setGeolocation({ ...ON_RUN, latitude: ON_RUN.latitude + 0.00003 })
    await page.waitForTimeout(1500)
    await expect(card).toBeHidden()
    await context.setGeolocation({ latitude: 45.595, longitude: 6.9, accuracy: 10 })
    await expect(card).toContainText('You’re off the runs')
    await context.setGeolocation(LONDON)
    await expect(card).toBeHidden()
  })
})

/** Gives the test browsers, which have no sensors, a compass that has been allowed. */
const addCompass = (page: Page) =>
  page.addInitScript(() => {
    const sensor = Object.assign(class extends Event {}, { requestPermission: async () => 'granted' })
    Object.defineProperty(window, 'DeviceOrientationEvent', { value: sensor })
  })

/** Holds the phone facing one way for a moment, as its compass would report it. */
async function face(page: Page, degrees: number) {
  await page.evaluate(async (heading) => {
    const name = 'ondeviceorientationabsolute' in window ? 'deviceorientationabsolute' : 'deviceorientation'
    for (let i = 0; i < 20; i++) {
      const event = new Event(name)
      Object.assign(event, { absolute: true, alpha: (360 - heading) % 360, beta: 0, gamma: 0, webkitCompassHeading: heading })
      dispatchEvent(event)
      await new Promise((resolve) => setTimeout(resolve, 70))
    }
  }, degrees)
}
/** Which way something points on screen, in degrees clockwise from up. */
const pointing = (page: Page, selector: string) =>
  page.locator(selector).evaluate((element) => {
    const { a, b } = new DOMMatrix(getComputedStyle(element).transform)
    return Math.round((Math.atan2(b, a) * 180) / Math.PI + 360) % 360
  })

test.describe('facing', () => {
  test.use({ permissions: ['geolocation'], geolocation: ON_LIFT })

  test('shows a beam the way the phone faces', async ({ page, app }, testInfo) => {
    await addCompass(page)
    await page.goto(app.url)
    await mapReady(page)
    await expect(page.locator('#piste-map .position-dot')).toBeVisible()
    await expect(page.locator('#piste-map .beam')).toBeHidden()
    await page.getByRole('button', { name: 'Follow my position' }).click()
    await face(page, 90)
    await expect(page.locator('#piste-map .beam')).toBeVisible()
    // East is nearly straight up, on every map.
    expect(Math.abs((await pointing(page, '#piste-map .you')) - 350)).toBeLessThan(4)
    await page.screenshot({ path: testInfo.outputPath('beam.png') })

    // The resort's drawing looks from the west, so east is up its page.
    await choose(page, 'Resort’s drawing')
    await expect(page.locator('#official-map .beam')).toBeVisible()
    const up = await pointing(page, '#official-map .you')
    expect(Math.min(up, 360 - up)).toBeLessThan(50)
    await page.screenshot({ path: testInfo.outputPath('beam-resort-map.png') })
  })
})

test.describe('switching', () => {
  test.use({ permissions: ['geolocation'], geolocation: ON_LIFT })

  {
    test('keeps the same area on screen', async ({ page, app }) => {
      await page.goto(app.url)
      await mapReady(page)
      await expect.poll(() => dotOffset(page)).toBeLessThan(3)
      await drag(page, 70, -50)
      const before = await dotFromCentre(page, '#piste-map')
      expect(Math.hypot(before.x, before.y)).toBeGreaterThan(50)

      await choose(page, 'Satellite')
      const after = await dotFromCentre(page, '#real-map')
      expect(Math.hypot(after.x - before.x, after.y - before.y)).toBeLessThan(3)

      await choose(page, 'Piste map')
      const back = await dotFromCentre(page, '#piste-map')
      expect(Math.hypot(back.x - before.x, back.y - before.y)).toBeLessThan(3)
    })
  }

  test('keeps following after a switch', async ({ page, context, app }) => {
    await page.goto(app.url)
    await mapReady(page)
    await choose(page, 'Satellite')
    await context.setGeolocation({ ...ON_LIFT, longitude: ON_LIFT.longitude + 0.004 })
    await page.waitForTimeout(800)
    await expect.poll(() => dotOffset(page, '#real-map')).toBeLessThan(3)
  })
})

test.describe('far from the resort', () => {
  test.use({ permissions: ['geolocation'], geolocation: LONDON })

  test('says how far away it is and stays on the resort', async ({ page, app }) => {
    await page.goto(app.url)
    await mapReady(page)
    await expect(page.locator('#message')).toHaveText(/^You’re 8\d\d km from /)
    await expect(page.getByRole('button', { name: 'Follow my position' })).toHaveAttribute('aria-pressed', 'false')
  })
})

test.describe('official map', () => {
  test.use({
    permissions: ['geolocation'],
    geolocation: ON_LIFT,
  })
  const RESORT = '#official-map'
  const shown = (page: Page, map: string) => expect(page.locator('#map-tiles').locator('[aria-pressed=true]')).toHaveText(map, { timeout: 20_000 })

  test('is fetched from the resort and keeps the area on screen', async ({ page, app, resortImage }, testInfo) => {
    await page.goto(app.url)
    await mapReady(page)
    await choose(page, 'Resort’s drawing')
    await expect(page.locator(RESORT)).toHaveAttribute('data-ready', '')
    await shown(page, 'Resort’s drawing')
    await expect(page.locator('#map-credit')).toHaveAttribute('aria-label', /^Official map/)
    await expect(page.locator('#notice')).toBeHidden()
    await keptFile(page, 'official-map')
    await expect.poll(() => dotOffset(page, RESORT)).toBeLessThan(3)
    await page.screenshot({ path: testInfo.outputPath('official-map.png') })

    // There and back, after moving the view.
    await drag(page, 70, -50)
    const before = await dotFromCentre(page, RESORT)
    await choose(page, 'Satellite')
    await choose(page, 'Resort’s drawing')
    const after = await dotFromCentre(page, RESORT)
    expect(Math.hypot(after.x - before.x, after.y - before.y)).toBeLessThan(5)

    await choose(page, 'Piste map')
    await shown(page, 'Piste map')
    await expect(page.locator('#piste-map')).toBeVisible()
    expect(resortImage.asked).toBe(1)
  })

  test('is still there after closing the browser, with the resort unreachable', async ({ playwright, browserName, app }, testInfo) => {
    // An ordinary profile on disk: the private ones tests normally use may forget saved files.
    const profile = testInfo.outputPath('profile')
    const { defaultBrowserType: _, ...device } = testInfo.project.use as Record<string, unknown>
    const open = async () => {
      const context = await playwright[browserName].launchPersistentContext(profile, { ...device, serviceWorkers: 'block' })
      await modestPhone(context)
      await standInForTiles(context)
      return { context, resort: await standInForResort(context), page: await context.newPage() }
    }
    const first = await open()
    await first.page.goto(app.url)
    await mapReady(first.page)
    await choose(first.page, 'Resort’s drawing')
    await shown(first.page, 'Resort’s drawing')
    await keptFile(first.page, 'prefers-drawing')
    await expect(first.page.locator('#notice')).toBeHidden()
    await first.context.close()

    const second = await open()
    second.resort.available = false
    await second.page.goto(app.url)
    await shown(second.page, 'Resort’s drawing')
    await expect(second.page.locator(RESORT)).toHaveAttribute('data-ready', '', { timeout: 20_000 })
    expect(second.resort.asked).toBe(0)
    await second.context.close()
    await rm(profile, { recursive: true, force: true })
  })

  test('accepts the smaller copy that phones are sent', async ({ page, app, resortImage }) => {
    resortImage.small = true
    await page.goto(app.url)
    await mapReady(page)
    await choose(page, 'Resort’s drawing')
    await shown(page, 'Resort’s drawing')
  })

  test('explains when it can’t be fetched or has changed', async ({ page, app, resortImage }) => {
    await page.goto(app.url)
    await mapReady(page)
    resortImage.available = false
    await choose(page, 'Resort’s drawing')
    await expect(page.locator('#notice')).toHaveText(/^Couldn’t get/)
    await shown(page, 'Piste map')

    resortImage.available = true
    resortImage.changed = true
    await choose(page, 'Resort’s drawing')
    await expect(page.locator('#notice')).toHaveText(/changed its piste map/)
    await expect(page.locator('#piste-map')).toBeVisible()
  })
})

test.describe('saving maps', () => {
  test.skip(({ browserName }) => browserName !== 'chromium', 'Playwright supports service workers only in Chromium')

  test('can pause, carry on, and then show every map with no network', async ({ page, context, app }, testInfo) => {
    test.skip(testInfo.project.name !== 'pixel', 'Saves every tile, which is slow on GitHub, so one profile is enough')
    test.setTimeout(300_000)
    await page.goto(app.url)
    await mapReady(page)
    await offlineReady(page)
    const button = page.locator('#download')
    // Not on the card: in the menu, with a green dot on the menu button until they're saved.
    await expect(page.locator('#browse #download')).toHaveCount(0)
    await expect(page.locator('#open-about')).toHaveAttribute('data-badge', '#34c759')
    await page.getByRole('button', { name: 'Menu and SOS' }).click()
    await expect(button).toHaveText(/^Save maps offline\s*Recommended$/)
    await expect(button.locator('mark')).toHaveText('Recommended')
    await page.screenshot({ path: testInfo.outputPath('save-maps-row.png') })

    await button.click()
    await expect(button).toHaveText(/^Saving maps [1-9]\d?%/)
    await page.screenshot({ path: testInfo.outputPath('saving.png') })
    await button.click()
    await expect(button).toHaveText(/^Save maps offline/)
    await expect(page.locator('#maps-ready')).toHaveText(/^Maps \d+% saved$/)

    // What was saved is kept after closing the app.
    await page.reload()
    await expect(page.locator('#maps-ready')).toHaveText(/^Maps \d+% saved$/)
    await page.getByRole('button', { name: 'Menu and SOS' }).click()
    await button.click()
    await expect(page.locator('#maps-ready')).toHaveText('Satellite and topographic maps saved', { timeout: 240_000 })
    await expect(button).toBeHidden()
    await expect(page.locator('#open-about')).not.toHaveAttribute('data-badge')
    await page.close()

    await app.stop()
    await context.unrouteAll()
    await context.setOffline(true)
    // Only the saved copies may be used, not tiles kept because they were looked at.
    const reopened = await context.newPage()
    await reopened.goto(app.url)
    await reopened.evaluate(() => caches.delete('map-tiles'))
    const failed: string[] = []
    reopened.on('requestfailed', (request) => {
      // The map cancels requests it no longer needs; those are not failures.
      if (request.failure()?.errorText !== 'net::ERR_ABORTED') failed.push(request.url())
    })
    await reopened.reload()
    await mapReady(reopened)
    await expect(reopened.locator('#maps-ready')).toHaveText('Satellite and topographic maps saved')
    await choose(reopened, 'Topographic')
    await reopened.getByRole('button', { name: '3D' }).click()
    await reopened.waitForTimeout(2500)
    await reopened.screenshot({ path: testInfo.outputPath('offline-3d.png') })
    // Towards the horizon, the map may ask for more detail than was saved, and enlarges the broadest level instead.
    const level = (url: string) => Number((/TILEMATRIX=(\d+)/.exec(url) ?? /\/(\d+)\/\d+\/\d+(\.pbf)?$/.exec(url))?.[1] ?? 0)
    expect(failed.filter((url) => level(url) <= 8)).toEqual([])
  })

  test('says so when the connection drops, and can carry on', async ({ page, context, app }) => {
    test.setTimeout(60_000)
    await page.goto(app.url)
    await mapReady(page)
    await context.route('https://data.geopf.fr/**', (route) => route.abort())
    await page.getByRole('button', { name: 'Menu and SOS' }).click()
    await page.locator('#download').click()
    await expect(page.locator('#download-problem')).toHaveText(/^Saving maps stopped/, { timeout: 30_000 })
    await expect(page.locator('#download')).toHaveText(/^Save maps offline/)
  })
})

test.describe('installed app', () => {
  test.skip(({ browserName }) => browserName !== 'chromium', 'Playwright supports service workers only in Chromium')

  test('opens with no network after the first visit', async ({ page, context, app }) => {
    const problems: string[] = []
    await page.goto(app.url)
    await mapReady(page)
    await offlineReady(page)
    await page.close()

    await app.stop()
    await context.setOffline(true)
    const reopened = await context.newPage()
    reopened.on('pageerror', (error) => problems.push(error.message))
    await reopened.goto(app.url)
    await mapReady(reopened)
    await expect(reopened.locator('#offline-badge')).toBeVisible()
    await expect(reopened.locator('#version')).toContainText('Version 0.1.0')
    expect(problems).toEqual([])
  })

  test('waits for a tap before installing an update', async ({ page, app }) => {
    await page.goto(app.url)
    await mapReady(page)
    await offlineReady(page)
    await expect(page.locator('#update')).toBeHidden()

    app.release()
    await page.reload()
    await page.evaluate(() => document.body.setAttribute('data-same-page', ''))
    await expect(page.locator('#update')).toBeVisible({ timeout: 20_000 })
    await page.waitForTimeout(1000)
    await expect(page.locator('body')).toHaveAttribute('data-same-page')

    await page.locator('#update').click()
    await expect(page.locator('body')).not.toHaveAttribute('data-same-page')
    await expect(page.locator('#update')).toBeHidden()
  })

  test('meets the browser’s install requirements', async ({ page, context, app }) => {
    await page.goto(app.url)
    await mapReady(page)
    await offlineReady(page)
    const devtools = await context.newCDPSession(page)
    const { errors } = await devtools.send('Page.getAppManifest')
    expect(errors).toEqual([])
    const { installabilityErrors } = await devtools.send('Page.getInstallabilityErrors')
    // Test browsers run in a private profile, which is the one allowed complaint.
    expect(installabilityErrors.filter((error) => error.errorId !== 'in-incognito')).toEqual([])
  })
})

test.describe('finding the way', () => {
  test.use({ permissions: ['geolocation'], geolocation: ON_RUN })

  test('starts from a name, however it is typed', async ({ page, app }) => {
    await page.goto(app.url)
    await mapReady(page)
    await expect(page.locator('#here')).toBeVisible()
    await page.getByRole('button', { name: 'Where to?' }).click()
    const search = page.getByRole('searchbox', { name: 'Search for a place' })
    await search.fill('CRET serru du haut')
    await expect(page.locator('#quick')).toBeHidden()
    await expect(page.locator('#found button')).toHaveText(['Crêt Serru du Haut'])
    await search.fill('nowhere at all')
    await expect(page.locator('#found')).toContainText('Nothing here has that name')
    // With a keyboard over the bottom of the screen, the box stays above it and doesn't move as the list shrinks.
    const KEYBOARD = 300
    await page.evaluate((tall) => document.body.style.setProperty('--keyboard', `${tall}px`), KEYBOARD)
    await search.focus()
    await page.waitForTimeout(400)
    const top = (await search.boundingBox())!.y
    expect(top + (await search.boundingBox())!.height).toBeLessThan(page.viewportSize()!.height - KEYBOARD)
    await search.fill('zzzz')
    await page.waitForTimeout(200)
    expect(Math.abs((await search.boundingBox())!.y - top)).toBeLessThan(2)
    await page.evaluate(() => document.body.style.removeProperty('--keyboard'))
    await search.fill('brevettes')
    await page.locator('#found').getByRole('button', { name: 'Les Brevettes' }).click()
    await expect(page.locator('#preview-to')).toHaveText('Les Brevettes')
  })

  test('keeps back runs and lifts too hard for them, until asked', async ({ page, app }, testInfo) => {
    await page.goto(app.url)
    await mapReady(page)
    const upTo = (level: string) => page.evaluate((level) => {
      const input = document.querySelector<HTMLInputElement>(`input[name="hardest"][value="${level}"]`)!
      input.checked = true
      input.dispatchEvent(new Event('change'))
    }, level)
    await upTo('easy')
    await unfold(page)
    await page.locator('#runs').click()
    const runs = page.locator('#picker details[data-kind="run"]')
    const black = runs.getByRole('button', { name: /Crêt Serru du Haut/ })
    await expect(black).toBeHidden()
    const more = runs.getByRole('button', { name: /^Show harder runs \(\d+\)$/ })
    await more.scrollIntoViewIfNeeded()
    await page.screenshot({ path: testInfo.outputPath('list-by-level.png') })
    await more.click()
    await expect(black).toBeVisible()
    await runs.getByRole('button', { name: 'Hide harder runs' }).click()
    await expect(black).toBeHidden()
    await expect(page.locator('#picker details[data-kind="lift"] .more')).toHaveText('Show lifts to harder runs (1)')
    // Opened again, the groups are as they were left, but harder ones are put away.
    await more.click()
    await page.locator('#picker').getByRole('button', { name: 'Close' }).click()
    await page.locator('#go').click()
    await expect(runs).toHaveAttribute('open', '')
    await expect(black).toBeHidden()
    // Asked for by name, it is found all the same.
    await page.getByRole('searchbox', { name: 'Search for a place' }).fill('serru')
    await expect(page.locator('#found').getByRole('button', { name: /Crêt Serru du Haut/ })).toBeVisible()
    await page.locator('#picker').getByRole('button', { name: 'Close' }).click()
    await upTo('advanced')
    await page.locator('#runs').click()
    await expect(page.locator('#picker .more')).toHaveCount(0)
  })

  test('keeps back food and toilets only got to by harder runs, until asked', async ({ page, app }, testInfo) => {
    await page.goto(app.url)
    await mapReady(page)
    const upTo = (level: string) => page.evaluate((level) => {
      const input = document.querySelector<HTMLInputElement>(`input[name="hardest"][value="${level}"]`)!
      input.checked = true
      input.dispatchEvent(new Event('change'))
    }, level)
    await upTo('novice')
    await page.locator('#go').click()
    const food = page.locator('#picker details[data-kind="restaurant"]')
    await food.locator('summary').click()
    const far = food.getByRole('button', { name: 'Les Marquises', exact: true })
    await expect(food.getByRole('button', { name: 'Le Cairn', exact: true })).toBeVisible()
    await expect(far).toBeHidden()
    const more = food.getByRole('button', { name: 'Show food reached by harder runs (4)' })
    await more.scrollIntoViewIfNeeded()
    await page.screenshot({ path: testInfo.outputPath('food-by-level.png') })
    await more.click()
    await expect(far).toBeVisible()
    await expect(page.locator('#picker details[data-kind="toilets"] .more')).toHaveText('Show toilets reached by harder runs (2)')
    // By name, it is found all the same.
    await page.getByRole('searchbox', { name: 'Search for a place' }).fill('marquises')
    await expect(page.locator('#found').getByRole('button', { name: 'Les Marquises', exact: true })).toBeVisible()
    await page.locator('#picker').getByRole('button', { name: 'Close' }).click()
    await upTo('easy')
    await page.locator('#go').click()
    await expect(food.locator('.more')).toHaveCount(0)
  })

  test('has shortcuts, which fold away to show more map', async ({ page, app }) => {
    await page.goto(app.url)
    await mapReady(page)
    await expect(page.locator('#here')).toBeVisible()
    await unfold(page)
    await page.locator('#lifts').click()
    await expect(page.locator('#picker details[data-kind="lift"]')).toHaveAttribute('open', '')
    await page.locator('#picker').getByRole('button', { name: 'Close' }).click()
    await page.locator('#runs').click()
    await expect(page.locator('#picker details[data-kind="run"]')).toHaveAttribute('open', '')
    await page.locator('#picker').getByRole('button', { name: 'Close' }).click()
    await expect(page.locator('#picker')).toBeHidden()

    const handle = (await page.getByRole('button', { name: 'Shortcuts' }).boundingBox())!
    const pull = async (by: number) => {
      // Still after the last pull, or it is taken hold of where it was.
      await page.waitForTimeout(600)
      const { y } = (await page.locator('#sheet').boundingBox())!
      await page.mouse.move(handle.x + handle.width / 2, y + 12)
      await page.mouse.down()
      await page.mouse.move(handle.x + handle.width / 2, y + 12 + by, { steps: 4 })
      await page.mouse.up()
    }
    await pull(90)
    await expect(page.locator('#shortcuts')).toBeHidden()
    await pull(-90)
    await expect(page.locator('#shortcuts')).toBeVisible()
  })
})

test.describe('3D detail', () => {
  test.use({ permissions: ['geolocation'], geolocation: ON_LIFT })

  test('stays off on a modest phone until asked for, and is remembered', async ({ page, app }, testInfo) => {
    // Test machines have no graphics chip, so a map full of trees takes them seconds to draw.
    test.setTimeout(240_000)
    const problems: string[] = []
    page.on('pageerror', (error) => problems.push(error.message))
    const scenery: string[] = []
    page.on('request', (request) => {
      if (request.url().includes('scenery')) scenery.push(request.url())
    })
    await page.goto(app.url)
    await mapReady(page)
    const button = page.locator('#tilt')
    await expect(button).toHaveAttribute('aria-pressed', 'false')
    expect(scenery).toEqual([])
    await expect(page.locator('body')).not.toHaveClass(/\bglass\b/)
    await page.getByRole('button', { name: 'Menu and SOS' }).click()
    await page.screenshot({ path: testInfo.outputPath('menu.png') })
    await page.locator('.segments').getByText('On', { exact: true }).click()
    await page.locator('#about').getByRole('button', { name: 'Close' }).click()
    await expect(button).toHaveAttribute('aria-pressed', 'true')
    // Glass panels too, which take work to blur.
    await expect(page.locator('body')).toHaveClass(/\bglass\b/)
    await expect.poll(() => scenery.length, { timeout: 60_000 }).toBeGreaterThan(0)
    await page.waitForTimeout(3000)
    await page.screenshot({ path: testInfo.outputPath('scenery.png'), timeout: 60_000 })

    await page.reload()
    await expect(button).toHaveAttribute('aria-pressed', 'true', { timeout: 60_000 })
    expect(problems).toEqual([])
  })
})

test('hides food and toilets when asked, and remembers', async ({ page, app }, testInfo) => {
  await page.goto(app.url)
  await mapReady(page)
  await page.getByRole('button', { name: 'Choose a map' }).click()
  const places = page.getByRole('switch', { name: 'Food and toilets' })
  await expect(places).toBeChecked()
  await page.screenshot({ path: testInfo.outputPath('maps.png') })
  await places.uncheck()
  await keptFile(page, 'shows-places')
  await page.reload()
  await mapReady(page)
  await page.getByRole('button', { name: 'Choose a map' }).click()
  await expect(places).not.toBeChecked()
})

test.describe('sun, lifts and webcams', () => {
  test.use({ permissions: ['geolocation'], geolocation: ON_RUN })

  test('show the sun along a run and over the map, and list the webcams', async ({ page, app }, testInfo) => {
    await page.goto(app.url)
    await mapReady(page)
    await expect(page.locator('#here')).toBeVisible()
    await page.waitForTimeout(800)
    const { width, height } = page.viewportSize()!
    await page.mouse.click(width / 2, height / 2)
    await expect(page.locator('#line-title')).toHaveText('La Savonnette')
    await expect(page.locator('#line-summary')).toContainText(/^An? .*run\./)
    await expect(page.locator('#line-sun-say')).toHaveText(/^(Sun \d\d:\d\d–\d\d:\d\d|In the shade all day|No sun today)/, { timeout: 20_000 })
    // Midday, wherever the slider's day starts and ends.
    await page.locator('#line-sun-time').evaluate((input: HTMLInputElement) => {
      input.value = String((Number(input.min) + Number(input.max)) / 2)
      input.dispatchEvent(new Event('input'))
    })
    await expect(page.locator('#line-sun-read')).toHaveText(/^\d\d:\d\d: (in the sun|partly in the sun|in the shade)$/)
    await page.locator('#line-sun').scrollIntoViewIfNeeded()
    await page.waitForTimeout(800)
    await page.screenshot({ path: testInfo.outputPath('sun-run.png') })
    await page.locator('#line-close').click()

    await page.getByRole('button', { name: 'Choose a map' }).click()
    await page.getByRole('switch', { name: 'Sun and shade' }).click()
    await page.locator('#maps').getByRole('button', { name: 'Close' }).click()
    await expect(page.locator('#sun-bar')).toBeVisible()
    await expect(page.locator('#sun-clock')).toHaveText(/^\d\d:\d\d$/)
    await page.getByRole('slider', { name: 'Time of day' }).evaluate((input: HTMLInputElement) => {
      input.value = input.max
      input.dispatchEvent(new Event('input'))
    })
    await page.waitForTimeout(800)
    await page.screenshot({ path: testInfo.outputPath('sun-map.png') })
    await page.getByRole('button', { name: 'Hide sun and shade' }).click()
    await expect(page.locator('#sun-bar')).toBeHidden()

    await page.getByRole('button', { name: 'Menu and SOS' }).click()
    await page.getByRole('button', { name: 'Webcams' }).click()
    const links = page.locator('#webcam-list a')
    await expect(links).toHaveCount(4)
    await expect(links.first()).toHaveAttribute('href', /saintefoy-ski\.com/)
    // Until the resort agrees, no picture of theirs is loaded.
    await expect(page.locator('#webcam-list iframe')).toHaveCount(0)
    await page.waitForTimeout(500)
    await page.screenshot({ path: testInfo.outputPath('webcams.png') })
  })
})

test.describe('places on the map', () => {
  // Standing at Les Brevettes, which is under the middle of the map while it follows them.
  test.use({ permissions: ['geolocation'], geolocation: { latitude: 45.579371, longitude: 6.903527, accuracy: 8 } })

  test('can be tapped to find the way there', async ({ page, app }, testInfo) => {
    await page.goto(app.url)
    await mapReady(page)
    await expect(page.locator('#here')).toBeVisible()
    // Slow machines are still gliding to where they are: wait until the map has arrived.
    await expect.poll(async () => {
      const { x, y } = await dotFromCentre(page, '#piste-map')
      return Math.hypot(x, y)
    }, { timeout: 20_000 }).toBeLessThan(40)
    await page.waitForTimeout(800)
    const { width, height } = page.viewportSize()!
    await page.mouse.click(width / 2, height / 2)
    await expect(page.locator('#preview-to')).toHaveText('Les Brevettes')
    await page.waitForTimeout(600)
    await page.screenshot({ path: testInfo.outputPath('place-tapped.png') })
    await page.getByRole('button', { name: 'Close route' }).click()
    await expect(page.locator('#preview')).toBeHidden()

    // With the dots hidden, there is nothing there to tap.
    await page.getByRole('button', { name: 'Choose a map' }).click()
    await page.getByRole('switch', { name: 'Food and toilets' }).click()
    await page.locator('#maps').getByRole('button', { name: 'Close' }).click()
    await expect(page.locator('#maps')).toBeHidden()
    await page.mouse.click(width / 2, height / 2)
    await page.waitForTimeout(800)
    await expect(page.locator('#preview')).toBeHidden()
  })
})

test.describe('friends', () => {
  test.use({ permissions: ['geolocation'], geolocation: { latitude: 45.579371, longitude: 6.903527, accuracy: 8 } })

  test('start a group, see a friend on the map, find the way to them, and leave', async ({ page, app }, testInfo) => {
    // A stand-in for the relay, with one friend already in the group.
    const sent: { method: string; url: string; body: unknown }[] = []
    let now = Date.now()
    await page.route('**/api/friends/*', async (route) => {
      const request = route.request()
      sent.push({ method: request.method(), url: request.url(), body: request.postDataJSON?.() ?? null })
      now += 1000
      const alex = { id: 'a1a1a1a1a1a1', name: 'Alex', at: { lat: 45.5801, lon: 6.9028 }, time: now - 4 * 60_000 }
      const start = sent.find(({ body }) => (body as { start?: boolean } | null)?.start)
      await route.fulfill({ json: { now, until: (start?.body as { until?: number } | undefined)?.until, friends: request.method() === 'DELETE' ? [] : [alex] } })
    })
    await page.goto(app.url)
    await mapReady(page)
    await expect(page.locator('#here')).toBeVisible()

    await page.getByRole('button', { name: 'Menu and SOS' }).filter({ visible: true }).click()
    await page.getByRole('button', { name: 'Friends' }).click()
    await expect(page.locator('#friends')).toBeVisible()
    // Once it has slid up: measured on the way, one after the other, they seem to be apart.
    await page.locator('#friends').evaluate((panel) => Promise.all(panel.getAnimations().map((each) => each.finished)))
    // The code box and its Join button stand level, the same height.
    const [box, join] = await Promise.all([page.locator('#friends-code').boundingBox(), page.locator('#friends-join').boundingBox()])
    expect(Math.abs(box!.height - join!.height)).toBeLessThan(1)
    expect(Math.abs(box!.y - join!.y)).toBeLessThan(1)
    // Nothing in it is wider than the panel, so it never scrolls sideways.
    expect(await page.locator('#friends').evaluate((panel) => panel.scrollWidth - panel.clientWidth)).toBeLessThanOrEqual(0)
    await page.locator('#friends .join').scrollIntoViewIfNeeded()
    await page.waitForTimeout(800)
    await page.screenshot({ path: testInfo.outputPath('friends-join.png') })
    await page.getByRole('button', { name: 'Start a group' }).click()
    await expect(page.locator('#friends-note')).toContainText('Add your name')
    await page.getByLabel('Your name').fill('Sam')
    await page.getByText('2 weeks').click()
    await page.getByRole('button', { name: 'Start a group' }).click()
    await expect(page.locator('#friends-group')).toHaveText(/^[2-9A-Z]{4}-[2-9A-Z]{4}$/)
    await expect(page.locator('#friends-list')).toContainText('Alex')
    await expect(page.locator('#friends-list')).toContainText('4 min ago')
    // Starting it told the relay how long it lasts.
    const until = (sent.find(({ body }) => (body as { start?: boolean } | null)?.start)!.body as { until: number }).until
    expect(until - Date.now()).toBeGreaterThan(13.9 * 24 * 3600_000)
    await expect(page.locator('#friends-ends')).toContainText(/^Ends \w{3} \d+ \w{3} at \d\d:\d\d\./)
    // It sent where Sam is, with a secret that only this phone knows.
    const posted = sent.find(({ method, body }) => method === 'POST' && (body as { at?: unknown }).at)!
    expect(posted.body).toMatchObject({ name: 'Sam' })
    expect((posted.body as { at: { lat: number } }).at.lat).toBeCloseTo(45.57937, 4)
    expect((posted.body as { secret: string }).secret).toMatch(/^[0-9a-f]{32}$/)
    await page.screenshot({ path: testInfo.outputPath('friends-panel.png') })

    await page.locator('#friends .grab').click()
    await expect(page.locator('#friends')).toBeHidden()
    await expect(page.locator('#piste-map .friend', { hasText: 'Alex' })).toBeVisible()
    await page.waitForTimeout(400)
    await page.screenshot({ path: testInfo.outputPath('friends-map.png') })
    // Close up, to see them as pucks.
    for (const [name, what] of [['friend-puck', page.locator('#piste-map .friend', { hasText: 'Alex' })], ['position-puck', page.locator('#piste-map .position-dot')]] as const) {
      const box = await what.boundingBox()
      if (box) await page.screenshot({ path: testInfo.outputPath(`${name}.png`), clip: { x: box.x - 30, y: box.y - 30, width: box.width + 60, height: box.height + 60 } })
    }
    await page.locator('#piste-map .friend', { hasText: 'Alex' }).click()
    await expect(page.locator('#pin-title')).toHaveText('Alex')
    await expect(page.locator('#pin-go')).toBeVisible()
    // The run under the dot is left alone.
    await page.waitForTimeout(600)
    await expect(page.locator('#pin-card')).toBeVisible()
    await expect(page.locator('#line')).toBeHidden()
    await page.locator('#pin-close').click()

    // Hiding takes Sam off the relay at once; leaving forgets the group.
    await page.getByRole('button', { name: 'Menu and SOS' }).filter({ visible: true }).click()
    await page.getByRole('button', { name: 'Friends' }).click()
    await page.getByRole('switch', { name: 'Share where I am' }).click()
    await expect.poll(() => sent.some(({ method }) => method === 'DELETE')).toBe(true)
    await page.getByRole('button', { name: 'Leave group' }).click()
    await expect(page.getByRole('button', { name: 'Start a group' })).toBeVisible()
    await expect(page.locator('#piste-map .friend')).toHaveCount(0)
  })

  test('follow one live: sent and fetched every couple of seconds, sliding along the map, and never in secret', async ({ page, app }, testInfo) => {
    test.slow()
    const sent: { time: number; body: { watch?: string; at?: unknown } | null }[] = []
    let watchers: string[] = []
    const began = Date.now()
    // Alex skis north at about 10 m/s.
    const alexAt = () => ({ lat: 45.5795 + ((Date.now() - began) / 1000) * 0.00009, lon: 6.9028 })
    await page.route('**/api/friends/*', async (route) => {
      const request = route.request()
      sent.push({ time: Date.now(), body: request.postDataJSON?.() ?? null })
      const now = Date.now()
      await route.fulfill({ json: { now, until: null, friends: [{ id: 'a1a1a1a1a1a1', name: 'Alex', at: alexAt(), time: now }], ...(request.method() === 'POST' && { watchers }) } })
    })
    await page.goto(app.url)
    await mapReady(page)
    await expect(page.locator('#here')).toBeVisible()
    await page.getByRole('button', { name: 'Menu and SOS' }).filter({ visible: true }).click()
    await page.getByRole('button', { name: 'Friends' }).click()
    await page.getByLabel('Your name').fill('Sam')
    await page.getByRole('button', { name: 'Start a group' }).click()
    await expect(page.locator('#friends-list')).toContainText('Alex')
    expect(sent.some(({ body }) => body?.watch)).toBe(false)
    await page.locator('#friends-list button').click()
    await expect(page.locator('#pin-title')).toHaveText('Alex')
    await expect(page.locator('#pin-note')).toContainText('Live')
    await expect(page.locator('#pin-save')).toBeHidden()
    const from = sent.length
    await page.waitForTimeout(9000)
    // About every two seconds, saying whom they are watching.
    const lately = sent.slice(from)
    expect(lately.length).toBeGreaterThanOrEqual(2)
    expect(lately.every(({ body }) => body?.watch === 'a1a1a1a1a1a1')).toBe(true)
    // Alex slides rather than hops: moving in most looks, a little each time, and stays on screen.
    const dot = page.locator('#piste-map .friend', { hasText: 'Alex' })
    const places = await dot.evaluate(async (element) => {
      const seen: number[] = []
      for (let i = 0; i < 40; i++) {
        seen.push(element.getBoundingClientRect().y)
        await new Promise((done) => setTimeout(done, 100))
      }
      return seen
    })
    const moves = places.slice(1).filter((y, i) => Math.abs(y - places[i]!) > 0.05).length
    expect(moves).toBeGreaterThan(8)
    expect(places.at(-1)!).toBeGreaterThan(0)
    expect(places.at(-1)!).toBeLessThan(page.viewportSize()!.height)
    await page.screenshot({ path: testInfo.outputPath('friend-live.png') })

    // Being watched is said.
    watchers = ['Alex']
    await expect(page.locator('#notice')).toContainText('Alex is following you live', { timeout: 20_000 })
    // Closing the card ends their own watching.
    await page.locator('#pin-close').click()
    await page.getByRole('button', { name: 'Menu and SOS' }).filter({ visible: true }).click()
    await page.getByRole('button', { name: 'Friends' }).click()
    await expect(page.locator('#friends-watched')).toContainText('Alex is following you live')
    await expect.poll(() => sent.at(-1)!.body?.watch, { timeout: 20_000 }).toBeUndefined()
    await page.screenshot({ path: testInfo.outputPath('friends-watched.png') })
    // It can be turned off, and then this phone sends no more often than usual.
    await page.getByRole('switch', { name: 'Let friends follow me live' }).click()
    await expect(page.locator('#friends-watched')).toBeHidden()
    await page.waitForTimeout(3000)
    const quiet = sent.length
    await page.waitForTimeout(8000)
    expect(sent.length - quiet).toBeLessThanOrEqual(1)
  })

  test('says when a group has ended, and lets them start another', async ({ page, app }, testInfo) => {
    let ended = false
    await page.route('**/api/friends/*', (route) =>
      ended ? route.fulfill({ status: 410, json: { error: 'ended' } }) : route.fulfill({ json: { now: Date.now(), until: null, friends: [] } }),
    )
    await page.goto(app.url)
    await mapReady(page)
    await page.getByRole('button', { name: 'Menu and SOS' }).filter({ visible: true }).click()
    await page.getByRole('button', { name: 'Friends' }).click()
    await page.getByLabel('Your name').fill('Sam')
    await page.getByText('No end').click()
    await page.screenshot({ path: testInfo.outputPath('friends-start.png') })
    await page.getByRole('button', { name: 'Start a group' }).click()
    await expect(page.locator('#friends-ends')).toHaveText('No end date. Leave the group when you’re done.')
    ended = true
    await page.locator('#friends .grab').click()
    await page.getByRole('button', { name: 'Menu and SOS' }).filter({ visible: true }).click()
    await page.getByRole('button', { name: 'Friends' }).click()
    await expect(page.locator('#friends-note')).toContainText('has ended')
    await expect(page.getByRole('button', { name: 'Start a group' })).toBeVisible()
  })

  test('opens ready to join from an invitation link', async ({ page, app }) => {
    await page.route('**/api/friends/*', (route) => route.fulfill({ json: { now: Date.now(), friends: [] } }))
    await page.goto(`${app.url}#friends=ABCD2345`)
    // Someone new chooses their resort first, then the invitation opens.
    await chooseResort(page)
    await expect(page.locator('#friends')).toBeVisible()
    await expect(page.getByLabel('Group code')).toHaveValue('ABCD-2345')
    await expect(page).not.toHaveURL(/friends=/)
  })
})

test('leaves no ring on the menu button after a tap closes the menu', async ({ page, app }) => {
  await page.goto(app.url)
  await mapReady(page)
  await page.locator('#open-about').click()
  await expect(page.locator('#about')).toBeVisible()
  await page.locator('#about .grab').click()
  await expect(page.locator('#about')).toBeHidden()
  await expect.poll(() => page.evaluate(() => document.activeElement?.id ?? '')).not.toBe('open-about')
})

test.describe('away from the resort', () => {
  // A phone on the other side of the world still shows the resort's own times.
  test.use({ timezoneId: 'Pacific/Auckland' })

  test('shows sun times by the resort’s clocks', async ({ page, app }) => {
    await page.goto(app.url)
    await mapReady(page)
    await page.getByRole('button', { name: 'Choose a map' }).click()
    await page.getByRole('switch', { name: 'Sun and shade' }).click()
    await page.locator('#maps').getByRole('button', { name: 'Close' }).click()
    const slider = page.getByRole('slider', { name: 'Time of day' })
    const sunrise = Number(await slider.evaluate((input: HTMLInputElement) => {
      input.value = input.min
      input.dispatchEvent(new Event('input'))
      return input.min
    }))
    const paris = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Paris', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(sunrise)
    await expect(page.locator('#sun-clock')).toHaveText(paris)
    // Sunrise in the Alps is in the morning there, whatever the time is in New Zealand.
    expect(Number(paris.slice(0, 2))).toBeGreaterThanOrEqual(5)
    expect(Number(paris.slice(0, 2))).toBeLessThanOrEqual(9)
  })
})

test('sets up the first time only, over a few screens, and can switch resort from the menu', async ({ page, app }, testInfo) => {
  test.setTimeout(90_000)
  await page.goto(app.url)
  const setup = page.locator('#setup')
  await expect(setup.getByRole('heading', { name: 'Language' })).toBeVisible()
  await expect(setup.getByRole('button', { name: 'English' })).toHaveAttribute('aria-pressed', 'true')
  await page.waitForTimeout(400)
  await page.screenshot({ path: testInfo.outputPath('setup-0-language.png') })
  await setup.getByRole('button', { name: 'Next' }).click()
  await expect(setup.getByRole('heading', { name: 'Choose your resort' })).toBeVisible()
  // A back gesture may close it: it comes straight back.
  await setup.evaluate((dialog: HTMLDialogElement) => dialog.close())
  await expect(setup).toBeVisible()
  await expect(setup.getByRole('button', { name: /Sainte Foy/ })).toHaveAttribute('aria-pressed', 'true')
  await page.waitForTimeout(500)
  await page.screenshot({ path: testInfo.outputPath('setup-1-resort.png') })
  await setup.getByRole('button', { name: 'Next' }).click()

  await expect(setup.getByRole('heading', { name: 'How hard do you ski?' })).toBeVisible()
  await setup.getByRole('button', { name: 'Blue' }).click()
  await expect(setup.getByText('Up to blue')).toBeVisible()
  await expect(setup.getByRole('button', { name: 'Black' })).toHaveClass(/off/)
  await page.waitForTimeout(400)
  await page.screenshot({ path: testInfo.outputPath('setup-2-difficulty.png') })
  await setup.getByRole('button', { name: 'Back' }).click()
  await expect(setup.getByRole('heading', { name: 'Choose your resort' })).toBeVisible()
  await setup.getByRole('button', { name: 'Next' }).click()
  await setup.getByRole('button', { name: 'Next' }).click()

  await expect(setup.getByRole('heading', { name: 'Allow access' })).toBeVisible()
  // As if they tap Allow in the phone's own question.
  await page.context().grantPermissions(['geolocation'])
  await setup.getByRole('button', { name: 'Allow location' }).click()
  await expect(setup.getByRole('button', { name: 'Allow location' })).toHaveText('Allowed')
  await setup.getByRole('button', { name: 'Allow compass' }).click()
  await expect(setup.getByRole('button', { name: 'Allow compass' })).not.toHaveText('…')
  await page.screenshot({ path: testInfo.outputPath('setup-3-permissions.png') })
  await setup.getByRole('button', { name: 'Next' }).click()

  await expect(setup.getByRole('heading', { name: 'Save maps for offline use?' })).toBeVisible()
  await expect(setup.getByRole('button', { name: /^Save them now/ })).toContainText(/About \d+ MB/)
  await page.waitForTimeout(400)
  await page.screenshot({ path: testInfo.outputPath('setup-4-maps.png') })
  await setup.getByRole('button', { name: /^Later/ }).click()
  await setup.getByRole('button', { name: 'Done' }).click()
  await expect(setup).toBeHidden()
  await mapReady(page)
  await expect(page.locator('#open-difficulty')).toHaveText('Difficulty · Easy runs')

  await page.reload()
  await mapReady(page)
  await expect(setup).toBeHidden()

  await page.getByRole('button', { name: 'Menu and SOS' }).filter({ visible: true }).click()
  await page.getByRole('button', { name: 'Switch resort' }).click()
  await expect(page.locator('#resort-list .resort[aria-current="true"]')).toContainText('You’re here')
  await page.locator('#resorts .grab').click()
  await expect(page.locator('#resorts')).toBeHidden()
})

test.describe('in another resort', () => {
  // The middle of the second resort's area, while the first is shown.
  test.use({ permissions: ['geolocation'], geolocation: { latitude: 45.4575, longitude: 6.89, accuracy: 10 } })

  test('offers to switch to it, and can be told not now', async ({ page, app }, testInfo) => {
    await page.goto(app.url)
    await mapReady(page)
    const note = page.locator('#other-resort')
    await expect(note).toBeVisible()
    await expect(note).toContainText('You’re in Tignes.')
    await expect(page.locator('#message')).toBeHidden()
    await page.screenshot({ path: testInfo.outputPath('other-resort.png') })
    await note.getByRole('button', { name: 'Not now' }).click()
    await expect(note).toBeHidden()

    await page.reload()
    await mapReady(page)
    await expect(note).toBeVisible()
    await note.getByRole('button', { name: 'Switch' }).click()
    await mapReady(page)
    await expect(note).toBeHidden()
    await page.getByRole('button', { name: 'Menu and SOS' }).filter({ visible: true }).click()
    await page.getByRole('button', { name: 'Switch resort' }).click()
    await expect(page.locator('#resort-list .resort[aria-current="true"]')).toContainText('Tignes')
  })
})

test.describe('in French and German', () => {
  test.use({ locale: 'fr-FR' })

  test('speaks the phone’s language, and can change it while setting up and from the menu', async ({ page, app }, testInfo) => {
    test.setTimeout(90_000)
    await page.goto(app.url)
    const setup = page.locator('#setup')
    await expect(setup.getByRole('heading', { name: 'Langue' })).toBeVisible()
    await expect(setup.getByRole('button', { name: 'Français' })).toHaveAttribute('aria-pressed', 'true')
    await expect(page.locator('html')).toHaveAttribute('lang', 'fr')
    await setup.getByRole('button', { name: 'Deutsch' }).click()
    await expect(setup.getByRole('heading', { name: 'Sprache' })).toBeVisible()
    await setup.getByRole('button', { name: 'Weiter' }).click()
    await expect(setup.getByRole('heading', { name: 'Wähle dein Skigebiet' })).toBeVisible()
    await setup.getByRole('button', { name: 'Zurück' }).click()
    await setup.getByRole('button', { name: 'Français' }).click()
    for (let screen = 0; screen < 2; screen++) await setup.getByRole('button', { name: 'Suivant' }).click()
    await expect(setup.getByText('Jusqu’à rouge')).toBeVisible()
    await page.screenshot({ path: testInfo.outputPath('fr-setup-difficulty.png') })
    for (let screen = 0; screen < 2; screen++) await setup.getByRole('button', { name: 'Suivant' }).click()
    await setup.getByRole('button', { name: /^Plus tard/ }).click()
    await setup.getByRole('button', { name: 'Terminé' }).click()
    await expect(setup).toBeHidden()
    await expect(page.locator('#veil')).toHaveCount(0, { timeout: 10_000 })
    await expect(page.locator('#piste-map')).toHaveAttribute('data-ready', '', { timeout: 20_000 })
    await expect(page.getByRole('button', { name: 'Où aller ?' }).first()).toBeVisible()
    await page.waitForTimeout(800)
    await page.screenshot({ path: testInfo.outputPath('fr-map.png') })

    // A run's card, in French.
    await page.getByRole('button', { name: 'Où aller ?' }).first().click()
    await page.screenshot({ path: testInfo.outputPath('fr-where-to.png') })
    await page.keyboard.press('Escape')

    await page.getByRole('button', { name: 'Menu et SOS' }).filter({ visible: true }).click()
    await page.screenshot({ path: testInfo.outputPath('fr-menu.png') })
    await page.getByRole('button', { name: /^Langue · Français/ }).click()
    await page.getByRole('button', { name: 'Deutsch' }).click()
    await expect(page.locator('html')).toHaveAttribute('lang', 'de')
    await expect(page.locator('#veil')).toHaveCount(0, { timeout: 10_000 })
    await expect(setup).toBeHidden()
    await page.getByRole('button', { name: 'Menü und SOS' }).filter({ visible: true }).click()
    await page.waitForTimeout(400)
    await page.screenshot({ path: testInfo.outputPath('de-menu.png') })
  })
})

test('saves the maps straight away if asked to while setting up', async ({ page, app, browserName }) => {
  test.skip(browserName !== 'chromium', 'Saving maps needs the service worker')
  await page.goto(app.url)
  const setup = page.locator('#setup')
  for (let screen = 0; screen < 4; screen++) await setup.getByRole('button', { name: 'Next' }).click()
  await setup.getByRole('button', { name: 'Done' }).click()
  await expect(page.locator('#download')).toHaveText(/^Saving maps/, { timeout: 20_000 })
})

test('chooses the hardest run from the menu, shows it in its colour, and keeps it', async ({ page, app }, testInfo) => {
  await page.goto(app.url)
  await mapReady(page)
  // Not on the card any more: in the menu.
  await expect(page.locator('#shortcuts #difficulty')).toHaveCount(0)
  await page.getByRole('button', { name: 'Menu and SOS' }).click()
  const row = page.locator('#open-difficulty')
  await expect(row).toHaveText('Difficulty · Most runs')
  await expect(row).toHaveAttribute('data-colour', '#e0202b')
  await row.click()
  const card = page.locator('#difficulty-card')
  await expect(card).toBeVisible()
  await expect(page.locator('#about')).toBeHidden()
  await expect(card.getByRole('button', { name: 'Black' })).toContainText('Everything')
  // Red and easier are lit; black is greyed.
  await expect(card.getByRole('button', { name: 'Black' })).toHaveClass(/off/)
  await expect(card.getByRole('button', { name: 'Green' })).not.toHaveClass(/off/)
  await page.waitForTimeout(400)
  await page.screenshot({ path: testInfo.outputPath('difficulty-open.png') })
  await card.getByRole('button', { name: 'Blue' }).click()
  await expect(card).toBeHidden()
  await expect(row).toHaveText('Difficulty · Easy runs')
  await expect(row).toHaveAttribute('data-colour', '#1667e0')
  // Where to? uses it, and it is still there next time.
  await page.getByRole('button', { name: 'Where to?' }).click()
  await expect(page.locator('#limit input[value="easy"]')).toBeChecked()
  await page.reload()
  await mapReady(page)
  await expect(page.locator('#open-difficulty')).toHaveText('Difficulty · Easy runs')
})

test.describe('favourites', () => {
  test.use({ permissions: ['geolocation'], geolocation: ON_RUN })

test('stars a run, finds it in Saved, and opens its card from there', async ({ page, app }, testInfo) => {
  // A long walk through the cards: starring, Saved, a restaurant, and back.
  test.slow()
  await page.goto(app.url)
  await mapReady(page)
  await expect(page.locator('#here')).toBeVisible()
  await page.waitForTimeout(800)
  const { width, height } = page.viewportSize()!
  await page.mouse.click(width / 2, height / 2)
  await expect(page.locator('#line-title')).toHaveText('La Savonnette')
  const star = page.locator('#line-favourite')
  await expect(star).toHaveAttribute('aria-label', 'Add to favourites')
  await star.click()
  await expect(star).toHaveAttribute('aria-label', 'Favourite')
  await expect(star).toHaveAttribute('aria-pressed', 'true')
  await page.screenshot({ path: testInfo.outputPath('starred.png') })
  await page.locator('#line-close').click()

  // Kept after closing the app.
  await page.reload()
  await mapReady(page)
  await page.getByRole('button', { name: 'Menu and SOS' }).click()
  await page.locator('#open-saved').click()
  await expect(page.locator('#saved-favourites .line')).toHaveText([/^La SavonnetteRun/])
  await expect(page.locator('#saved-none')).toBeHidden()
  await page.screenshot({ path: testInfo.outputPath('saved.png') })
  await page.locator('#saved-favourites .line').click()
  await expect(page.locator('#line-title')).toHaveText('La Savonnette')
  await expect(page.locator('#line-favourite')).toHaveAttribute('aria-label', 'Favourite')

  // Chosen from Where to, its way there has the star too, to take it off from there.
  await page.locator('#line-close').click()
  await page.getByRole('button', { name: 'Where to?' }).click()
  await page.locator('#favourite-list button').first().click()
  const onWay = page.locator('#preview-favourite')
  await expect(onWay).toHaveAttribute('aria-pressed', 'true')
  await onWay.click()
  await expect(onWay).toHaveAttribute('aria-pressed', 'false')
  await onWay.click()
  await expect(onWay).toHaveAttribute('aria-pressed', 'true')
  await page.locator('#preview-close').click()
  await page.getByRole('button', { name: 'Menu and SOS' }).click()
  await page.locator('#open-saved').click()
  await page.locator('#saved-favourites .line').click()

  // A restaurant can be starred too, from its way there, and is listed with the run.
  await page.locator('#line-close').click()
  await page.getByRole('button', { name: 'Where to?' }).click()
  await page.locator('#nearest-restaurant').click()
  await page.locator('#preview-favourite').click()
  await expect(page.locator('#preview-favourite')).toHaveAttribute('aria-pressed', 'true')
  await page.locator('#preview-close').click()
  await page.getByRole('button', { name: 'Menu and SOS' }).click()
  await page.locator('#open-saved').click()
  await expect(page.locator('#saved-favourites .line')).toHaveCount(2)
  await expect(page.locator('#saved-favourites .line').first()).toContainText('Restaurant')
  await page.locator('#saved-favourites .line').first().click()
  await expect(page.locator('#preview-favourite')).toHaveAttribute('aria-pressed', 'true')
  await page.locator('#preview-favourite').click()
  await page.locator('#preview-close').click()
  await page.getByRole('button', { name: 'Menu and SOS' }).click()
  await page.locator('#open-saved').click()
  await page.locator('#saved-favourites .line').click()

  // Taken off again.
  await page.locator('#line-favourite').click()
  await expect(page.locator('#line-favourite')).toHaveAttribute('aria-label', 'Add to favourites')
  await page.locator('#line-close').click()
  await page.getByRole('button', { name: 'Menu and SOS' }).click()
  await page.locator('#open-saved').click()
  await expect(page.locator('#saved-favourites .line')).toHaveCount(0)
  await expect(page.locator('#saved-none')).toBeVisible()
})
})

test.describe('sliding a line in Saved', () => {
  test.use({ geolocation: ON_RUN, permissions: ['geolocation'] })
  test('left removes it, right shares it, and a tap still opens it', async ({ page, app }, testInfo) => {
    test.slow()
    await page.addInitScript(() => {
      Object.defineProperty(navigator, 'share', { value: async (data: object) => void Object.assign(window, { shared: data }) })
    })
    const saved = async () => {
      await page.getByRole('button', { name: 'Menu and SOS' }).click()
      await page.locator('#open-saved').click()
      await page.waitForTimeout(500)
    }
    const slide = async (name: string, by: number) => {
      const box = (await page.locator('#saved-card .line', { hasText: name }).boundingBox())!
      const [x, y] = [box.x + (by < 0 ? box.width - 20 : 20), box.y + box.height / 2]
      await page.mouse.move(x, y)
      await page.mouse.down()
      await page.mouse.move(x + by, y, { steps: 6 })
      await page.mouse.up()
      await page.waitForTimeout(400)
    }
    await page.goto(app.url)
    await mapReady(page)
    await expect(page.locator('#here')).toBeVisible()
    await page.getByRole('button', { name: 'Where to?' }).click()
    await page.locator('#nearest-restaurant').click()
    const place = (await page.locator('#preview-to').textContent())!
    await page.locator('#preview-favourite').click()
    await page.locator('#preview-close').click()
    // A pin of their own.
    await unfold(page)
    await page.locator('#drop').click()
    await page.locator('#drop-pin').click()
    await page.locator('#aim-set').click()
    await page.locator('#pin-save').click()
    await page.locator('#pin-name').fill('Lunch')
    await page.locator('#naming-form button[type="submit"]').last().click()
    await page.locator('#pin-close').click()

    await saved()
    await expect(page.locator('#saved-card .line')).toHaveCount(2)
    // Slid a little, the button shows; the end of the slide opens nothing.
    await slide('Lunch', 100)
    await page.screenshot({ path: testInfo.outputPath('slid-right.png') })
    await page.getByRole('button', { name: 'Share Lunch' }).click()
    await expect.poll(() => page.evaluate(() => (window as unknown as { shared?: { url: string } }).shared?.url)).toContain('name=Lunch')
    await slide(place, 100)
    await page.getByRole('button', { name: `Share ${place}` }).click()
    await expect.poll(() => page.evaluate(() => (window as unknown as { shared: { url: string } }).shared.url)).toContain(encodeURIComponent(place))
    const { url } = await page.evaluate(() => (window as unknown as { shared: { url: string } }).shared)
    await slide('Lunch', -100)
    await page.screenshot({ path: testInfo.outputPath('slid-left.png') })
    await expect(page.locator('#saved-card')).toBeVisible()
    await page.getByRole('button', { name: 'Remove Lunch' }).click()
    await expect(page.locator('#saved-card .line')).toHaveCount(1)
    await expect(page.locator('#saved-pins-title')).toBeHidden()
    // All the way across removes it outright.
    await slide(place, -(page.viewportSize()!.width * 0.75))
    await expect(page.locator('#saved-none')).toBeVisible()
    await page.locator('#saved-card').getByRole('button', { name: 'Close' }).click()
    await saved()
    await expect(page.locator('#saved-card .line')).toHaveCount(0)

    // Gone for good, and the shared link opens at the place, with a way there.
    await page.goto('about:blank')
    await page.goto(url)
    await mapReady(page)
    await expect(page.locator('#pin-card')).toContainText(place)
    await expect(page.locator('#pin-go')).toBeVisible()
    await page.locator('#pin-close').click()
    await saved()
    await expect(page.locator('#saved-card .line')).toHaveCount(0)
  })
})

test.describe('harder ways', () => {
  test.use({ permissions: ['geolocation'], geolocation: ON_RUN })

  test('a lift’s card always says Directions, and asks before a way with a harder run', async ({ page, app }, testInfo) => {
    await page.goto(app.url)
    await mapReady(page)
    await expect(page.locator('#here')).toBeVisible()
    // A lift only reached by a red run from here, starred while any run will do, to open its card from Saved.
    await page.getByRole('button', { name: 'Where to?' }).click()
    await page.locator('summary', { hasText: 'Lifts' }).click()
    await page.locator('#picker').getByRole('button', { name: 'Aiguille', exact: true }).click()
    await page.locator('#preview-favourite').click()
    await page.locator('#preview-close').click()
    await page.getByRole('button', { name: 'Menu and SOS' }).click()
    await page.locator('#open-difficulty').click()
    await page.locator('[data-hardest="easy"]').click()
    await page.waitForTimeout(800)
    await page.getByRole('button', { name: 'Menu and SOS' }).click()
    await page.locator('#open-saved').click()
    await page.locator('#saved-favourites .line').click()
    await expect(page.locator('#line-title')).toHaveText('Aiguille')
    await expect(page.locator('#line-go')).toHaveText('Directions')
    await page.screenshot({ path: testInfo.outputPath('directions.png') })

    // No: nothing changes.
    let asked = ''
    page.once('dialog', (dialog) => {
      asked = dialog.message()
      void dialog.dismiss()
    })
    await page.locator('#line-go').click()
    await expect.poll(() => asked).toMatch(/^Go with a harder run\?\n\n.*red run/)
    await expect(page.locator('#line-title')).toBeVisible()
    await expect(page.locator('#preview-title')).toBeHidden()

    // Yes: the way there, with the harder run.
    page.once('dialog', (dialog) => void dialog.accept())
    await page.locator('#line-go').click()
    await expect(page.locator('#preview-to')).toContainText('Aiguille')
  })

  test('asks too when the way keeps to their colours but for the run they are on', async ({ page, app }) => {
    await page.goto(app.url)
    await mapReady(page)
    await page.getByRole('button', { name: 'Menu and SOS' }).click()
    await page.locator('#open-difficulty').click()
    await page.locator('[data-hardest="easy"]').click()
    await expect(page.locator('#here')).toBeVisible()
    await page.waitForTimeout(800)
    let asked = ''
    page.once('dialog', (dialog) => {
      asked = dialog.message()
      void dialog.dismiss()
    })
    // Anywhere from the red run they stand on is down it first.
    await page.getByRole('button', { name: 'Where to?' }).click()
    await page.locator('summary', { hasText: 'Lifts' }).click()
    await page.locator('#picker').getByRole('button', { name: 'Grand Plan', exact: true }).click()
    await expect.poll(() => asked).toMatch(/^Go with a harder run\?\n\nThe way there takes La Savonnette/)
    await expect(page.locator('#preview-title')).toBeHidden()
    page.once('dialog', (dialog) => void dialog.accept())
    await page.locator('#picker').getByRole('button', { name: 'Grand Plan', exact: true }).click()
    await expect(page.locator('#preview-to')).toContainText('Grand Plan')
    await expect(page.locator('#preview-warning')).toContainText('La Savonnette')
  })

  test('asks over Saved, which stays if they say no, and closes if they say yes', async ({ page, app }) => {
    test.slow()
    await page.goto(app.url)
    await mapReady(page)
    await expect(page.locator('#here')).toBeVisible()
    await page.getByRole('button', { name: 'Where to?' }).click()
    await page.locator('#nearest-restaurant').click()
    await page.locator('#preview-favourite').click()
    await page.locator('#preview-close').click()
    // Home, dropped in the middle of the map.
    await unfold(page)
    await page.locator('#home').click()
    await page.locator('#aim-set').click()
    await page.locator('#pin-close').click()
    await page.getByRole('button', { name: 'Menu and SOS' }).click()
    await page.locator('#open-difficulty').click()
    await page.locator('[data-hardest="easy"]').click()
    await page.waitForTimeout(800)
    await page.getByRole('button', { name: 'Menu and SOS' }).click()
    await page.locator('#open-saved').click()
    // Home is listed once, not again as a pin.
    await expect(page.locator('#saved-pins-list .line')).toHaveCount(1)

    let asked = ''
    page.once('dialog', (dialog) => {
      asked = dialog.message()
      void dialog.dismiss()
    })
    await page.locator('#saved-favourites .line').click()
    await expect.poll(() => asked).toContain('Go with a harder run?')
    await expect(page.locator('#saved-card')).toBeVisible()
    await expect(page.locator('#preview')).toBeHidden()
    page.once('dialog', (dialog) => void dialog.accept())
    await page.locator('#saved-favourites .line').click()
    await expect(page.locator('#saved-card')).toBeHidden()
    await expect(page.locator('#preview')).toBeVisible()
  })
})

test('pages opened from the menu go back to it', async ({ page, app }) => {
  await page.goto(app.url)
  await mapReady(page)
  await page.getByRole('button', { name: 'Menu and SOS' }).click()
  for (const [open, name] of [['open-friends', 'friends'], ['switch-resort', 'resorts'], ['open-difficulty', 'difficulty'], ['switch-language', 'languages'], ['open-saved', 'saved'], ['open-credits', 'credits']]) {
    await page.locator(`#${open}`).click()
    await expect(page.locator('#about')).toBeHidden()
    await page.locator(`#${name}-back`).click()
    await expect(page.locator('#about')).toBeVisible()
    await expect(page.locator(`#${name}-back`)).toBeHidden()
  }
})

test.describe('in the resort, far from every run', () => {
  // On its edge, two kilometres from the nearest lift.
  test.use({ permissions: ['geolocation'], geolocation: { latitude: 45.56, longitude: 6.8825, accuracy: 10 } })

  test('there are still directions, from the nearest lift, to look at', async ({ page, app }, testInfo) => {
    await page.goto(app.url)
    await mapReady(page)
    await page.getByRole('button', { name: 'Where to?' }).click()
    await page.locator('summary', { hasText: 'Lifts' }).click()
    await page.locator('#picker').getByRole('button', { name: 'Arpettaz', exact: true }).click()
    await expect(page.locator('#preview-to')).toContainText('Arpettaz')
    await expect(page.locator('#preview-note')).toContainText('From the Grand Plan lift, the nearest to you')
    // Nowhere to start from yet, so only a preview.
    await expect(page.locator('#preview-start')).toBeHidden()
    await expect(page.locator('#preview-play')).toBeVisible()
    await page.screenshot({ path: testInfo.outputPath('far.png') })
    await page.locator('#preview-favourite').click()
    await page.locator('#preview-close').click()
    await page.getByRole('button', { name: 'Menu and SOS' }).click()
    await page.locator('#open-saved').click()
    await page.locator('#saved-favourites .line').click()
    await expect(page.locator('#line-go')).toBeVisible()
    await expect(page.locator('#line-way')).toContainText('from the Grand Plan lift')
    await page.screenshot({ path: testInfo.outputPath('card.png') })
    // Once they are by a run, they can start.
    await page.context().setGeolocation({ latitude: 45.57915, longitude: 6.9102, accuracy: 10 })
    await expect(page.locator('#line-way')).not.toContainText('from the Grand Plan lift', { timeout: 15_000 })
    await page.locator('#line-go').click()
    await expect(page.locator('#preview-start')).toBeVisible()
  })
})

test('a page opens at its top, however far down the last one was', async ({ page, app }) => {
  // Short, so that the menu and the credits both scroll.
  await page.setViewportSize({ width: 360, height: 520 })
  await page.goto(app.url)
  await mapReady(page)
  await page.getByRole('button', { name: 'Menu and SOS' }).click()
  const top = (id: string) => page.locator(id).evaluate((dialog) => dialog.scrollTop)
  for (let i = 0; i < 2; i++) {
    await page.locator('#about').evaluate((dialog) => (dialog.scrollTop = dialog.scrollHeight))
    expect(await top('#about')).toBeGreaterThan(50)
    await page.locator('#open-credits').click()
    await expect(page.locator('#credits')).toBeVisible()
    expect(await top('#credits')).toBe(0)
    await page.locator('#credits').evaluate((dialog) => (dialog.scrollTop = dialog.scrollHeight))
    await page.locator('#credits-back').click()
    await expect(page.locator('#about')).toBeVisible()
    await expect(page.locator('#credits')).toBeHidden()
  }
})

test.describe('changing where a route starts', () => {
  test.use({ permissions: ['geolocation'], geolocation: { latitude: 45.5785, longitude: 6.898, accuracy: 10 } })

  const lift = async (page: Page, name: string) => {
    const list = page.locator('#picker details[data-kind="lift"]')
    if (!(await list.evaluate((each) => (each as HTMLDetailsElement).open))) await list.locator('summary').click()
    await list.getByRole('button', { name, exact: true }).click()
  }

  test('the start and the destination can be chosen, and swapped', async ({ page, app }, testInfo) => {
    await page.goto(app.url)
    await mapReady(page)
    await expect(page.locator('#here')).toBeVisible()
    await page.getByRole('button', { name: 'Where to?' }).click()
    await lift(page, 'Aiguille')
    const [from, to, start] = [page.locator('#preview-from'), page.locator('#preview-to'), page.locator('#preview-start')]
    await expect(from).toHaveText('My location')
    await expect(to).toHaveText('Aiguille')
    await expect(start).toBeVisible()
    await page.waitForTimeout(800)
    await page.screenshot({ path: testInfo.outputPath('ends.png') })

    // From somewhere else, it is only to look at.
    await from.click()
    await expect(page.locator('#picker-here')).toBeVisible()
    await expect(page.locator('#quick')).toBeHidden()
    await page.waitForTimeout(400)
    await page.screenshot({ path: testInfo.outputPath('choose-start.png') })
    await lift(page, 'Marquise')
    await expect(page.locator('#picker')).toBeHidden()
    await expect(from).toHaveText('Marquise')
    await expect(to).toHaveText('Aiguille')
    await expect(start).toBeHidden()
    await expect(page.locator('#preview-note')).toContainText('start from My location')
    await page.waitForTimeout(800)
    await page.screenshot({ path: testInfo.outputPath('chosen.png') })

    // Changed round, by the button and by choosing the other end again.
    await page.getByRole('button', { name: 'Swap start and destination' }).click()
    await expect(from).toHaveText('Aiguille')
    await expect(to).toHaveText('Marquise')
    await to.click()
    await expect(page.locator('#picker-here')).toBeHidden()
    await lift(page, 'Aiguille')
    await expect(from).toHaveText('Marquise')
    await expect(to).toHaveText('Aiguille')

    // A new destination, and back to setting off from here.
    await to.click()
    await lift(page, 'Arpettaz')
    await expect(to).toHaveText('Arpettaz')
    await from.click()
    await page.locator('#picker-here').click()
    await expect(from).toHaveText('My location')
    await expect(start).toBeVisible()

    // The list is as it was, next time it opens from the map.
    await page.locator('#preview-close').click()
    await page.getByRole('button', { name: 'Where to?' }).click()
    await expect(page.locator('#picker-here')).toBeHidden()
    await expect(page.locator('#quick')).toBeVisible()
  })

  test('off the runs, it starts at the nearest lift, which they can walk to', async ({ page, app }, testInfo) => {
    await page.context().setGeolocation({ latitude: 45.5745, longitude: 6.8925, accuracy: 10 })
    await page.goto(app.url)
    await mapReady(page)
    await expect(page.locator('#here')).toContainText('off the runs')
    await page.getByRole('button', { name: 'Where to?' }).click()
    await lift(page, 'Aiguille')
    await expect(page.locator('#preview-from')).toHaveText('Grand Plan')
    await expect(page.locator('#preview-note')).toContainText('From the nearest lift')
    await page.waitForTimeout(800)
    await page.screenshot({ path: testInfo.outputPath('from-lift.png') })
    await page.locator('#preview-start').click()
    await expect(page.locator('#banner-now')).toContainText('Get to the Grand Plan lift')
    // Walking there is not leaving the route.
    for (const step of [1, 2, 3, 4]) {
      await page.context().setGeolocation({ latitude: 45.5745 + step * 0.00005, longitude: 6.8925, accuracy: 10 })
      await page.waitForTimeout(700)
    }
    await expect(page.locator('#banner-now')).toContainText('Get to the Grand Plan lift')
  })
})
