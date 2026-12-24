import { expect, type Page } from '@playwright/test'
import { ready, test } from './server'

test.use({ permissions: ['geolocation'], geolocation: { latitude: 45.578098, longitude: 6.897545, accuracy: 8 } })

const open = async (page: Page) => {
  await page.getByRole('button', { name: 'Menu and SOS' }).filter({ visible: true }).click()
  await page.getByRole('button', { name: 'Report a problem' }).click()
  await expect(page.locator('#report')).toBeVisible()
}

test('a report says only what was chosen, waits without signal, and goes once', async ({ page, app }, testInfo) => {
  test.slow()
  // Counted by the server itself: WebKit's stand-ins miss what is sent once a service worker is in charge.
  const { got } = app.reports
  await page.goto(app.url)
  await ready(page)
  await expect(page.locator('#here')).toBeVisible()
  await open(page)
  // Only the iPhone app can take a picture.
  await expect(page.locator('#report-picture-line')).toBeHidden()
  await page.getByRole('button', { name: 'Send' }).click()
  await expect(page.locator('#report-note')).toContainText('Say what went wrong first')
  expect(got).toHaveLength(0)
  await page.screenshot({ path: testInfo.outputPath('report.png') })
  await page.locator('#report-text').fill('The map went blank')
  await page.getByRole('button', { name: 'Send' }).click()
  await expect(page.locator('#notice')).toContainText('Report sent')
  expect(got).toHaveLength(1)
  expect(got[0]).toMatchObject({ text: 'The map went blank', about: { resort: 'sainte-foy' } })
  expect(got[0]).not.toHaveProperty('at')
  expect(got[0]).not.toHaveProperty('picture')

  // No signal: kept, through closing the app, and sent once there is some.
  app.reports.down = true
  await open(page)
  await expect(page.locator('#report-text')).toHaveValue('')
  await page.locator('#report-text').fill('And again')
  await page.getByRole('switch', { name: 'Add where I am' }).click()
  await page.getByRole('button', { name: 'Send' }).click()
  await expect(page.locator('#notice')).toContainText('Report saved')
  app.reports.down = false
  await page.reload()
  await expect.poll(() => got.length, { timeout: 30_000 }).toBe(2)
  expect(got[1]).toMatchObject({ text: 'And again', at: { lat: 45.578098, lon: 6.897545 } })
  await page.waitForTimeout(1500)
  await page.reload()
  await page.waitForTimeout(4000)
  // One sent again, as the page closed before it heard back, has the same id, and the relay counts it once.
  expect(new Set(got.map(({ id }) => id)).size).toBe(2)
})
