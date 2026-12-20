import type { LayerSpecification, RasterDEMSourceSpecification, StyleSpecification } from 'maplibre-gl'
import type { BaseMap, ResortPack } from '../../core/resort.ts'
import planIgn from '../../styles/plan-ign.json'
import { ACCURACY_LAYER, directions, pathLayers, byZoom, ROUTE_NAMES, routeLayers, stepBack, FONT, LIFT_COLOUR, resortSources, RUN_COLOUR } from './layers.ts'
import type { Heights } from '../resorts.ts'
import { createScaleView, type MapView, type Pose } from './map-view.ts'

/** Stands for the height tiles until the map asks for one, as each has its own address. */
const HEIGHTS = 'https://heights.invalid/'
const SKY = '#dcebf7'
const SHADE = 'shade'

const STYLES: Record<string, unknown> = { 'plan-ign': planIgn }
const sourceOf = (base: BaseMap) => `base-${base.id}`

/** The layers that draw one background map: a single picture, or many parts drawn on the phone. */
function layersOf(base: BaseMap): LayerSpecification[] {
  const source = sourceOf(base)
  if (!base.style) return [{ id: source, type: 'raster', source }]
  const parts = STYLES[base.style] as LayerSpecification[] | undefined
  if (!parts) throw new Error(`No style called ${base.style}`)
  return parts.map((part) => ({ ...part, id: `${source}: ${part.id}`, source }) as LayerSpecification)
}

const baseLayers = (base: BaseMap): string[] => layersOf(base).map((layer) => layer.id)

/** Satellite or topo, with runs and lifts drawn on top. */
function realStyle(pack: ResortPack, levels: number[]): StyleSpecification {
  const round = { 'line-cap': 'round', 'line-join': 'round' } as const
  const background = pack.baseMaps.flatMap((base, i) =>
    layersOf(base).map((layer) => ({ ...layer, layout: { ...layer.layout, visibility: i === 0 ? 'visible' : 'none' } }) as LayerSpecification),
  )
  const heights: RasterDEMSourceSpecification = {
    type: 'raster-dem', encoding: 'terrarium', tileSize: 256, tiles: [`${HEIGHTS}{z}/{x}/{y}`],
    minzoom: Math.min(...levels), maxzoom: Math.max(...levels),
  }
  return {
    version: 8,
    sky: { 'sky-color': '#5b9bd8', 'horizon-color': SKY, 'fog-color': SKY, 'sky-horizon-blend': 0.6, 'horizon-fog-blend': 0.5, 'fog-ground-blend': 0.85 },
    sources: {
      heights,
      // The map library wants shading to have its own copy.
      [SHADE]: heights,
      ...Object.fromEntries(
        pack.baseMaps.map((base) => [
          sourceOf(base),
          base.style
            ? { type: 'vector', tiles: [base.tiles], maxzoom: base.maxZoom }
            : { type: 'raster', tiles: [base.tiles], tileSize: 256, maxzoom: base.maxZoom },
        ]),
      ),
      ...resortSources(pack),
    },
    layers: stepBack([
      { id: 'background', type: 'background', paint: { 'background-color': '#dfe6ea' } },
      ...background.filter((layer) => layer.type !== 'symbol'),
      {
        id: SHADE, type: 'hillshade', source: SHADE, layout: { visibility: 'none' },
        paint: { 'hillshade-exaggeration': 0.35, 'hillshade-shadow-color': '#46628c' },
      },
      { id: 'areas', type: 'fill', source: 'areas', paint: { 'fill-color': RUN_COLOUR, 'fill-opacity': 0.22 } },
      ...pathLayers(11, 20),
      { id: 'runs-casing', type: 'line', source: 'runs', layout: round, paint: { 'line-color': '#fff', 'line-width': byZoom(4, 11) } },
      { id: 'runs', type: 'line', source: 'runs', layout: round, paint: { 'line-color': RUN_COLOUR, 'line-width': byZoom(2.5, 7) } },
      { id: 'lifts-casing', type: 'line', source: 'lifts', paint: { 'line-color': '#fff', 'line-width': byZoom(5, 9) } },
      {
        id: 'lifts', type: 'line', source: 'lifts',
        paint: { 'line-color': LIFT_COLOUR, 'line-width': byZoom(3, 5), 'line-dasharray': [2, 1] },
      },
      directions(14, 25, 90, 2),
      ...routeLayers(4, 9),
      directions(14, 28, 90, 2, true),
      // The background's names go over the runs, or the runs would hide them. The app's own names come first where they clash.
      ...background.filter((layer) => layer.type === 'symbol'),
      ACCURACY_LAYER,
      {
        id: 'run-names', type: 'symbol', source: 'runs', minzoom: 13.5,
        layout: {
          'symbol-placement': 'line', 'symbol-spacing': 400,
          'text-field': ['get', 'name'], 'text-font': FONT, 'text-size': 14,
        },
        paint: { 'text-color': RUN_COLOUR, 'text-halo-color': '#fff', 'text-halo-width': 2.5 },
      },
      {
        id: 'lift-names', type: 'symbol', source: 'lifts',
        layout: { 'symbol-placement': 'line-center', 'text-field': ['get', 'name'], 'text-font': FONT, 'text-size': 16 },
        paint: { 'text-color': LIFT_COLOUR, 'text-halo-color': '#fff', 'text-halo-width': 2.5 },
      },
      ROUTE_NAMES(14, 17),
    ]),
  }
}

export interface RealMap extends MapView {
  /** Shows one of the resort's background maps, by its place in the list. */
  showBase(index: number): void
}

export function createRealMap(container: HTMLElement, pack: ResortPack, up: number, heights: Heights): RealMap {
  const levels = [...heights.keys()].map((key) => Number(key.split('/')[0]))
  const view = createScaleView(container, pack, up, realStyle(pack, levels), {
    heights: 'heights',
    address: (url) => (url.startsWith(HEIGHTS) ? (heights.get(url.slice(HEIGHTS.length)) ?? url) : url),
  })
  let base = 0
  let tilted = false
  // A satellite picture has real shadows already, and a flat map needs none.
  const shade = () => view.showLayers([SHADE], tilted && pack.baseMaps[base]!.style !== undefined)
  return {
    ...view,
    pose(pose: Pose, over) {
      view.pose(pose, over)
      if (pose.tilted === tilted) return
      tilted = pose.tilted
      shade()
    },
    showBase(index) {
      base = index
      pack.baseMaps.forEach((each, i) => view.showLayers(baseLayers(each), i === base))
      shade()
    },
  }
}
