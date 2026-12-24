import { readFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { extname, join } from 'node:path'
import { expect, test as base, type BrowserContext, type Page } from '@playwright/test'
import { fingerprint } from '../../core/fingerprint.ts'
import { encodePng } from '../../pipeline/png.ts'

const BASE = '/piste-app/'
const TYPES: Record<string, string> = {
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.json': 'application/json',
  '.webmanifest': 'application/manifest+json',
}

export interface AppServer {
  url: string
  /** Makes the service worker differ, as a new release would. */
  release(): void
  /** Problem reports, as they arrive. While `down`, they get no answer, as without signal. */
  reports: { got: Record<string, unknown>[]; down: boolean; answers: Record<string, unknown> }
  /** Takes the server away completely, so nothing can come from the network. */
  stop(): Promise<void>
}

/** Serves the build from a subfolder, as GitHub Pages does. */
async function startServer(): Promise<AppServer> {
  let releases = 0
  const reports: AppServer['reports'] = { got: [], down: false, answers: {} }
  const server = createServer(async (request, response) => {
    const { pathname } = new URL(request.url ?? '/', 'http://localhost')
    const name = pathname.slice(BASE.length) || 'index.html'
    if (name === 'api/reports/status' && request.method === 'POST') {
      if (reports.down) return void request.socket.destroy()
      return void response.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ answers: reports.answers }))
    }
    if (name === 'api/reports' && request.method === 'POST') {
      if (reports.down) return void request.socket.destroy()
      let body = ''
      for await (const part of request) body += part
      reports.got.push(JSON.parse(body))
      return void response.writeHead(200, { 'content-type': 'application/json' }).end('{"ok":true}')
    }
    try {
      if (!pathname.startsWith(BASE) || name.includes('..')) throw new Error('outside the app')
      let body = await readFile(join('dist-e2e', name))
      if (name === 'sw.js') body = Buffer.concat([body, Buffer.from(`\n// release ${releases}`)])
      response.writeHead(200, {
        'content-type': TYPES[extname(name)] ?? 'application/octet-stream',
        'cache-control': 'no-store',
      })
      response.end(body)
    } catch {
      response.writeHead(404).end()
    }
  })
  await new Promise<void>((resolve) => server.listen(0, 'localhost', resolve))

  return {
    url: `http://localhost:${(server.address() as AddressInfo).port}${BASE}`,
    reports,
    release: () => void releases++,
    stop: () =>
      new Promise<void>((resolve) => {
        server.close(() => resolve())
        server.closeAllConnections()
      }),
  }
}

// A 1 by 1 grey PNG, so tests never depend on the real map servers.
const TILE = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAAAAAA6fptVAAAACklEQVR4nGOYBgAAmACXII84hQAAAABJRU5ErkJggg==',
  'base64',
)

/** Stands in for the resort's drawing, which must never be in git: a patchwork of greys. */
function patchwork(width: number, height: number, seed: number) {
  const pixels = new Uint8Array(width * height * 4).fill(255)
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const patch = Math.floor((x / width) * 8) * 5 + Math.floor((y / height) * 6) * 3 + seed
      pixels.fill(90 + (patch % 11) * 14, (y * width + x) * 4, (y * width + x) * 4 + 3)
    }
  }
  return { file: encodePng(width, height, pixels), look: fingerprint(pixels, width, height) }
}
const { file: DRAWING, look: DRAWING_LOOK } = patchwork(1600, 1239, 0)
const { file: SMALL_DRAWING } = patchwork(800, 619, 0)
const { file: OTHER_DRAWING } = patchwork(1600, 1239, 4)

export interface ResortImage {
  available: boolean
  /** Serve a different drawing, as when the resort publishes a new map. */
  changed: boolean
  /** Serve a smaller copy, as the resort's server does for phones. */
  small: boolean
  asked: number
}

/** Answers for the resort's server, with the stand-in drawing. */
export async function standInForResort(context: BrowserContext): Promise<ResortImage> {
  const image: ResortImage = { available: true, changed: false, small: false, asked: 0 }
  await context.route(/\/pack-[^/]+\.json$/, async (route) => {
    const file = new URL(route.request().url()).pathname.slice(BASE.length)
    const pack = JSON.parse(await readFile(join('dist-e2e', file), 'utf8'))
    // Only resorts with an official map have one to stand in for.
    if (pack.official) {
      pack.official.url = 'https://resort.test/map.png'
      pack.official.fingerprint = DRAWING_LOOK
    }
    await route.fulfill({ json: pack })
  })
  await context.route('https://resort.test/**', (route) => {
    image.asked++
    if (!image.available) return route.abort()
    const body = image.changed ? OTHER_DRAWING : image.small ? SMALL_DRAWING : DRAWING
    return route.fulfill({ contentType: 'image/png', headers: { 'access-control-allow-origin': '*' }, body })
  })
  return image
}

/** Answers for the map tile servers, and lists every address asked for. */
export async function standInForTiles(context: BrowserContext): Promise<string[]> {
  const asked: string[] = []
  const note = (url: string) => !asked.includes(url) && asked.push(url)
  // WebKit doesn't always pass requests made by the map's background workers through the stand-in,
  // so every request is noted as well.
  context.on('request', (request) => request.url().startsWith('https://data.geopf.fr/') && note(request.url()))
  await context.route('https://data.geopf.fr/**', (route) => {
    note(route.request().url())
    // An empty file is a valid piece of a map drawn on the phone, with nothing on it.
    if (route.request().url().endsWith('.pbf')) {
      return route.fulfill({ contentType: 'application/x-protobuf', headers: { 'access-control-allow-origin': '*' }, body: '' })
    }
    return route.fulfill({ contentType: 'image/png', headers: { 'access-control-allow-origin': '*' }, body: TILE })
  })
  return asked
}

/** Passes for a phone with little memory, so the app leaves out the trees and lifts, which test machines draw very slowly. */
export const modestPhone = (context: BrowserContext) =>
  context.addInitScript(() => Object.defineProperty(navigator, 'deviceMemory', { value: 2, configurable: true }))

export const test = base.extend<{ app: AppServer; tiles: string[]; resortImage: ResortImage; modest: void }>({
  resortImage: [async ({ context }, use) => use(await standInForResort(context)), { auto: true }],
  modest: [
    async ({ context }, use) => {
      await modestPhone(context)
      await use()
    },
    { auto: true },
  ],
  /** Addresses of every map tile asked for. */
  tiles: [async ({ context }, use) => use(await standInForTiles(context)), { auto: true }],
  app: async ({}, use) => {
    const server = await startServer()
    await use(server)
    await server.stop()
  },
})

/** The first time, sets up as it goes: the phone's language, this resort, red runs, no questions, maps later. Then waits for the map. */
export async function ready(page: Page) {
  await page.locator('#setup[open], #piste-map[data-ready]').first().waitFor({ timeout: 20_000 })
  const setup = page.locator('#setup')
  if (await page.locator('#setup[open]').count()) {
    for (let screen = 0; screen < 4; screen++) await setup.getByRole('button', { name: 'Next' }).click()
    await setup.getByRole('button', { name: /^Later/ }).click()
    await setup.getByRole('button', { name: 'Done' }).click()
    await expect(setup).toBeHidden()
  }
  await expect(page.locator('#veil')).toHaveCount(0, { timeout: 10_000 })
  for (const id of ['#piste-map', '#real-map']) await expect(page.locator(id)).toHaveAttribute('data-ready', '', { timeout: 20_000 })
}
