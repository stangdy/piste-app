import { expect, type Page } from '@playwright/test'
import { ready, test } from './server'

test.use({ permissions: ['geolocation'], geolocation: { latitude: 45.578098, longitude: 6.897545, accuracy: 8 } })

const open = async (page: Page) => {
  await page.getByRole('button', { name: 'Menu and SOS' }).filter({ visible: true }).click()
  await page.locator('#open-report').click()
  // Once there are some, the list comes first.
  if (await page.locator('#reports').isVisible()) await page.locator('#report-new').click()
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
  expect(got[0]).toMatchObject({ text: 'The map went blank', about: { resort: 'sainte-foy', device: expect.stringMatching(/^Website, Mozilla/) } })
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

test('shows how each report is getting on, and says when there is an answer', async ({ page, app }, testInfo) => {
  test.slow()
  const menu = page.getByRole('button', { name: 'Menu and SOS' }).filter({ visible: true })
  const badge = page.locator('#open-about')
  await page.goto(app.url)
  await ready(page)
  app.reports.down = true
  await open(page)
  await page.locator('#report-text').fill('The map went blank by the lift')
  await page.getByRole('button', { name: 'Send' }).click()
  await expect(page.locator('#notice')).toContainText('Report saved')
  await expect(badge).toHaveAttribute('data-badge', '#ff9f0a')
  await expect(badge).not.toHaveAttribute('data-badge-text')
  await menu.click()
  await expect(page.locator('#open-report')).toContainText('Report a problem')
  await expect(page.locator('#open-report mark')).toHaveText('Waiting to send')
  await page.screenshot({ path: testInfo.outputPath('menu-waiting.png') })
  await page.locator('#open-report').click()
  const line = page.locator('#report-list button')
  await expect(line).toContainText(/The map went blank by the lift.*Status: Waiting to send/)
  // Never without a response, though nobody has written one.
  await line.click()
  await expect(page.locator('#report-state')).toHaveText('Status: Waiting to send')
  await expect(page.locator('#report-reply')).toHaveText('Your report is safe on this phone. It goes when you have signal.')
  await page.screenshot({ path: testInfo.outputPath('one.png') })

  // Back a page at a time, right up to the menu, with nothing half written lost.
  await page.locator('#report-about-back').click()
  await expect(page.locator('#reports')).toBeVisible()
  await page.locator('#report-new').click()
  await page.locator('#report-text').fill('Half a thought')
  await page.screenshot({ path: testInfo.outputPath('form.png') })
  await page.locator('#report-back').click()
  await expect(page.locator('#reports')).toBeVisible()
  await page.locator('#report-new').click()
  await expect(page.locator('#report-text')).toHaveValue('Half a thought')
  await page.locator('#report-back').click()
  await page.locator('#reports-back').click()
  await expect(page.locator('#about')).toBeVisible()
  await expect(page.locator('dialog[open]')).toHaveCount(1)

  // Signal again: it goes, and the reminder with it.
  app.reports.down = false
  await page.reload()
  await expect.poll(() => app.reports.got.length, { timeout: 30_000 }).toBeGreaterThan(0)
  await expect(badge).not.toHaveAttribute('data-badge', '#ff9f0a')

  // Answered: a number on the button, until it has been read.
  const id = String(app.reports.got[0]!['id'])
  app.reports.answers = { [id]: { state: 'fixed', reply: 'Thank you. It is mended in the next version.', at: Date.now(), steps: [{ state: 'received', at: Date.now() - 7_200_000 }, { state: 'looking', at: Date.now() - 3_600_000 }, { state: 'fixed', at: Date.now() }] } }
  await page.reload()
  await expect(badge).toHaveAttribute('data-badge-text', '1', { timeout: 30_000 })
  await page.screenshot({ path: testInfo.outputPath('badge.png') })
  await menu.click()
  await expect(page.locator('#open-report mark')).toHaveText('1 new')
  await page.locator('#open-report').click()
  await expect(line).toContainText('Status: Resolved')
  await expect(line.locator('mark')).toHaveText('New')
  await page.screenshot({ path: testInfo.outputPath('list.png') })
  await line.click()
  await expect(page.locator('#report-state')).toHaveText('Status: Resolved')
  await expect(page.locator('#report-reply')).toHaveText('Thank you. It is mended in the next version.')
  await expect(page.locator('#report-said')).toHaveText('The map went blank by the lift')
  await expect(page.locator('#report-steps h2')).toHaveText(['Sent', 'Received', 'In review', 'Resolved'])
  await expect(page.locator('#report-steps p')).toHaveText(Array(4).fill(/\d{1,2}:\d{2}/))
  await page.screenshot({ path: testInfo.outputPath('answer.png') })
  await expect(badge).not.toHaveAttribute('data-badge-text')
  await page.reload()
  await page.waitForTimeout(3000)
  await expect(badge).not.toHaveAttribute('data-badge-text')
})
