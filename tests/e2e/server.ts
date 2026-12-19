import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { extname, join } from 'node:path'
import { test as base, type BrowserContext } from '@playwright/test'
import { encodePng } from '../../pipeline/png.ts'

const BASE = '/piste-app/'
const TYPES: Record<string, string> = {
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.json': 'application/json',
  '.webmanifest': 'application/manifest+json',
}

export interface AppServer {
  url: string
  /** Makes the service worker differ, as a new release would. */
  release(): void
  /** Takes the server away completely, so nothing can come from the network. */
  stop(): Promise<void>
}

/** Serves the build from a subfolder, as GitHub Pages does. */
async function startServer(): Promise<AppServer> {
  let releases = 0
  const server = createServer(async (request, response) => {
    const { pathname } = new URL(request.url ?? '/', 'http://localhost')
    const name = pathname.slice(BASE.length) || 'index.html'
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

/** Stands in for the resort's drawing, which must never be in git: a plain grid. */
function grid(width: number, height: number): Buffer {
  const pixels = new Uint8Array(width * height * 4).fill(255)
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) if (x % 100 < 3 || y % 100 < 3) pixels.set([90, 120, 160], (y * width + x) * 4)
  }
  return Buffer.from(encodePng(width, height, pixels))
}
const DRAWING = grid(1600, 1239)

export interface ResortImage {
  available: boolean
  /** Serve a different file, as when the resort publishes a new map. */
  changed: boolean
  asked: number
}

/** Answers for the resort's server, with the stand-in drawing. */
export async function standInForResort(context: BrowserContext): Promise<ResortImage> {
  const image: ResortImage = { available: true, changed: false, asked: 0 }
  await context.route(/\/pack-[^/]+\.json$/, async (route) => {
    const file = new URL(route.request().url()).pathname.slice(BASE.length)
    const pack = JSON.parse(await readFile(join('dist-e2e', file), 'utf8'))
    pack.official.url = 'https://resort.test/map.png'
    pack.official.sha256 = createHash('sha256').update(DRAWING).digest('hex')
    await route.fulfill({ json: pack })
  })
  await context.route('https://resort.test/**', (route) => {
    image.asked++
    if (!image.available) return route.abort()
    const body = image.changed ? TILE : DRAWING
    return route.fulfill({ contentType: 'image/png', headers: { 'access-control-allow-origin': '*' }, body })
  })
  return image
}

/** Answers for the map tile servers, and lists every address asked for. */
export async function standInForTiles(context: BrowserContext): Promise<string[]> {
  const asked: string[] = []
  await context.route('https://data.geopf.fr/**', (route) => {
    asked.push(route.request().url())
    return route.fulfill({ contentType: 'image/png', headers: { 'access-control-allow-origin': '*' }, body: TILE })
  })
  return asked
}

export const test = base.extend<{ app: AppServer; tiles: string[]; resortImage: ResortImage }>({
  resortImage: [async ({ context }, use) => use(await standInForResort(context)), { auto: true }],
  /** Addresses of every map tile asked for. */
  tiles: [async ({ context }, use) => use(await standInForTiles(context)), { auto: true }],
  app: async ({}, use) => {
    const server = await startServer()
    await use(server)
    await server.stop()
  },
})
