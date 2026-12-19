import { readFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { extname, join } from 'node:path'
import { test as base } from '@playwright/test'

const BASE = '/piste-app/'
const TYPES: Record<string, string> = {
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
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

export const test = base.extend<{ app: AppServer }>({
  app: async ({}, use) => {
    const server = await startServer()
    await use(server)
    await server.stop()
  },
})
