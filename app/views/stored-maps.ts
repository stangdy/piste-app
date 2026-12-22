import { addProtocol, type StyleSpecification } from 'maplibre-gl'

/** Map tiles asked for with this scheme go through the app, which serves stored copies. */
const SCHEME = 'stored'
const WEB = 'https://'

let serving = false

/**
 * Where no service worker can serve stored maps, as in the iPhone app, the map
 * asks the app for every tile instead, with `load` finding the stored copy.
 */
export function serveStoredMaps(load: (url: string, signal: AbortSignal) => Promise<Response>): void {
  addProtocol(SCHEME, async ({ url }, abort) => {
    const response = await load(WEB + url.slice(SCHEME.length + 3), abort.signal)
    if (!response.ok) throw new Error(`${response.status} for ${url}`)
    return { data: await response.arrayBuffer() }
  })
  serving = true
}

/** Tile addresses on the web, sent through the app once it serves stored maps. Made-up '.invalid' ones are left alone. */
export function throughStore(style: StyleSpecification): StyleSpecification {
  if (!serving) return style
  const sources = Object.fromEntries(
    Object.entries(style.sources).map(([id, source]) => [
      id,
      'tiles' in source && source.tiles
        ? { ...source, tiles: source.tiles.map((url) => (url.startsWith(WEB) && !new URL(url.replace(/[{}]/g, '')).hostname.endsWith('.invalid') ? `${SCHEME}://${url.slice(WEB.length)}` : url)) }
        : source,
    ]),
  )
  return { ...style, sources } as StyleSpecification
}
