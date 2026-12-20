import { writeFile } from 'node:fs/promises'
import type { LayerSpecification, StyleSpecification } from 'maplibre-gl'

/**
 * Makes styles/plan-ign.json from the style IGN publishes for its vector map: only
 * what matters on a mountain, with larger names, and nothing that needs IGN's font
 * or icon servers, so that it works offline. Run: npm run topo-style
 */
const SOURCE = 'https://data.geopf.fr/annexes/ressources/vectorTiles/styles/PLAN.IGN/standard.json'

/** Parts of the map to keep. Lifts are left out, as the app draws its own. */
const KEEP = new Set([
  'fond_opaque', 'oro_relief', 'ocs_vegetation_surf', 'ocs_nature_sol_surf', 'hydro_surf', 'bati_zone_surf', 'bati_surf',
  'oro_courbe', 'oro_lin', 'hydro_reseau', 'routier_chemin', 'routier_route', 'routier_route_sup',
  'oro_ponc', 'toponyme_oro_ponc', 'toponyme_oro_lin', 'toponyme_hydro_ponc', 'toponyme_hydro_lin',
  'toponyme_ocs_ponc', 'toponyme_localite_ponc',
])
/** Map detail stops at this level, and is enlarged beyond it. */
const DEEPEST = 15
const WIDEST = 8
const BIGGER = 1.3

/** Multiplies a size, whether it is fixed or changes with zoom. */
function enlarge(size: unknown): unknown {
  if (typeof size === 'number') return Math.round(size * BIGGER * 10) / 10
  const { stops } = size as { stops: [number, number][] }
  return { stops: stops.map(([zoom, value]) => [zoom, Math.round(value * BIGGER * 10) / 10]) }
}

const response = await fetch(SOURCE)
if (!response.ok) throw new Error(`${response.status} for ${SOURCE}`)
const style = (await response.json()) as StyleSpecification

const layers = style.layers.flatMap((original): object[] => {
  if (original.type === 'background' || !KEEP.has(original['source-layer'] ?? '')) return []
  const layer = structuredClone(original) as LayerSpecification & { layout?: Record<string, unknown>; paint?: Record<string, unknown> }
  const { layout = {}, paint = {} } = layer as { layout?: Record<string, unknown>; paint?: Record<string, unknown> }
  if ((layer.maxzoom ?? 24) <= WIDEST || (layer.minzoom ?? 0) > DEEPEST + 1) return []
  if ('fill-pattern' in paint || 'line-pattern' in paint) return []
  // Detail that IGN hands over to its next level has to last, as there is no next level here.
  if ((layer.maxzoom ?? 24) > DEEPEST) delete layer.maxzoom
  if (layer.type === 'symbol') {
    // These carry a fixed angle, so they would end up upside down. Contours have their own labels too.
    if (!('text-field' in layout) || 'text-rotate' in layout) return []
    for (const key of Object.keys(layout)) if (key.startsWith('icon-')) delete layout[key]
    for (const key of Object.keys(paint)) if (key.startsWith('icon-')) delete paint[key]
    layout['text-font'] = ['sans-serif']
    layout['text-size'] = enlarge(layout['text-size'] ?? 16)
    if (layout['symbol-placement'] === 'line') layout['text-keep-upright'] = true
    if (paint['text-halo-color']) paint['text-halo-width'] = 2
  }
  return [layer]
})
await writeFile('styles/plan-ign.json', `${JSON.stringify(layers.map(({ source: _source, ...layer }: { source?: string }) => layer))}\n`)
console.log(`${layers.length} of ${style.layers.length} layers kept`)
