import { expect } from '@playwright/test'
import { test } from './server'

test('shows the app without overflowing the screen', async ({ page, app }, testInfo) => {
  const problems: string[] = []
  page.on('pageerror', (error) => problems.push(error.message))
  page.on('response', (response) => {
    if (!response.ok()) problems.push(`${response.status()} ${response.url()}`)
  })

  await page.goto(app.url)
  await expect(page.getByRole('heading', { name: 'Piste Map' })).toBeVisible()
  await expect(page.locator('#connection')).toHaveText('Online')
  await expect(page.locator('#version')).toContainText('Version 0.1.0')
  await expect(page.locator('#offline-ready')).toHaveText('Ready for offline use')
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0)

  await page.screenshot({ path: testInfo.outputPath('home.png') })
  await page.locator('#update').evaluate((button) => button.removeAttribute('hidden'))
  await page.screenshot({ path: testInfo.outputPath('update-ready.png') })
  expect(problems).toEqual([])
})

test.describe('installed app', () => {
  test.skip(({ browserName }) => browserName !== 'chromium', 'Playwright supports service workers only in Chromium')

  test('opens with no network after the first visit', async ({ page, context, app }) => {
    await page.goto(app.url)
    await expect(page.locator('#offline-ready')).toHaveText('Ready for offline use')
    await page.close()

    await app.stop()
    await context.setOffline(true)
    const reopened = await context.newPage()
    await reopened.goto(app.url)
    await expect(reopened.locator('#connection')).toHaveText('Offline')
    await expect(reopened.locator('#version')).toContainText('Version 0.1.0')
    await expect(reopened.locator('#offline-ready')).toHaveText('Ready for offline use')
    await expect(reopened.getByRole('heading')).toHaveCSS('font-size', '40px')
  })

  test('waits for a tap before installing an update', async ({ page, app }) => {
    await page.goto(app.url)
    await expect(page.locator('#offline-ready')).toHaveText('Ready for offline use')
    await expect(page.locator('#update')).toBeHidden()

    app.release()
    await page.reload()
    await page.evaluate(() => document.body.setAttribute('data-same-page', ''))
    await expect(page.locator('#update')).toBeVisible()
    await page.waitForTimeout(1000)
    await expect(page.locator('body')).toHaveAttribute('data-same-page')

    await page.locator('#update').click()
    await expect(page.locator('body')).not.toHaveAttribute('data-same-page')
    await expect(page.locator('#update')).toBeHidden()
  })

  test('meets the browser’s install requirements', async ({ page, context, app }) => {
    await page.goto(app.url)
    await expect(page.locator('#offline-ready')).toHaveText('Ready for offline use')
    const devtools = await context.newCDPSession(page)
    const { errors } = await devtools.send('Page.getAppManifest')
    expect(errors).toEqual([])
    const { installabilityErrors } = await devtools.send('Page.getInstallabilityErrors')
    // Test browsers run in a private profile, which is the one allowed complaint.
    expect(installabilityErrors.filter((error) => error.errorId !== 'in-incognito')).toEqual([])
  })
})
