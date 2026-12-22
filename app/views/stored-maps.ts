import type { StyleSpecification } from 'maplibre-gl'

const WEB = 'https://'
/** Where map tiles are asked for instead of the web, if anywhere. */
let SCHEME: string | null = null

/**
 * Where no service worker can serve stored maps, as in the iPhone app, the map
 * asks the device for every tile instead, on its own address scheme.
 */
export function serveStoredMaps(scheme: string): void {
  SCHEME = scheme
}

/** Tile addresses on the web, sent through the app once it serves stored maps. Made-up '.invalid' ones are left alone. */
export function throughStore(style: StyleSpecification): StyleSpecification {
  if (!SCHEME) return style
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
