import type { LayerSpecification, StyleSpecification } from 'maplibre-gl'
import type { BaseMap, ResortPack } from '../../core/resort.ts'
import planIgn from '../../styles/plan-ign.json'
import { ACCURACY_LAYER, directions, EDGE, pathLayers, byZoom, ROUTE_NAMES, routeLayers, stepBack, FONT, GLOW, LIFT_COLOUR, resortSources, RUN_EDGE, RUN_MIDDLE, RUN_NAME, type Width, RUN_COLOUR } from './layers.ts'
import type { Heights } from '../resorts.ts'
import { heightSource, SKY, tiltable } from './heights.ts'
import { createScaleView, type MapView, type Pose } from './map-view.ts'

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

/** Map labels that are about the ground itself, not heights or numbers. */
const isPlaceName = (layer: LayerSpecification) => layer.type === 'symbol' && layer.id.includes('toponyme') && !layer.id.includes('cote de courbe')

/** Another map's place names, made to read on a photo: white, with a soft dark edge. */
function namesOver(base: BaseMap, all: BaseMap[]): LayerSpecification[] {
  const from = all.find((each) => each.id === base.names)
  if (!from) return []
  return layersOf(from).filter(isPlaceName).map((layer) => {
    const water = layer.id.includes('hydro')
    return {
      ...layer,
      id: `${sourceOf(base)} names: ${layer.id}`,
      paint: { 'text-color': water ? '#d6ecff' : '#ffffff', 'text-halo-color': 'rgba(0, 0, 0, 0.7)', 'text-halo-width': 1.6, 'text-halo-blur': 0.6 },
    } as LayerSpecification
  })
}

const baseLayers = (base: BaseMap, all: BaseMap[]): string[] => [...layersOf(base), ...namesOver(base, all)].map((layer) => layer.id)

/** How wide the lighter middle of a run is, and of one they picked. */
const RUN: Width = [byZoom, 2.5, 7]
const PICKED: Width = [byZoom, 4, 11]

/** Satellite or topographic, with runs and lifts drawn on top. */
function realStyle(pack: ResortPack, heightTiles: Heights): StyleSpecification {
  const round = { 'line-cap': 'round', 'line-join': 'round' } as const
  const background = pack.baseMaps.flatMap((base, i) =>
    [...layersOf(base), ...namesOver(base, pack.baseMaps)].map((layer) => ({ ...layer, layout: { ...layer.layout, visibility: i === 0 ? 'visible' : 'none' } }) as LayerSpecification),
  )
  const heights = heightSource(heightTiles)
  return {
    version: 8,
    sky: SKY,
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
      { id: 'runs-casing', type: 'line', source: 'runs', layout: round, paint: { 'line-blur': EDGE / 2, 'line-color': RUN_EDGE, 'line-width': byZoom(3.9, 9.6) } },
      { id: 'runs', type: 'line', source: 'runs', layout: round, paint: { 'line-blur': EDGE / 2, 'line-color': RUN_MIDDLE, 'line-width': byZoom(RUN[1], RUN[2]) } },
      { id: 'lifts-casing', type: 'line', source: 'lifts', paint: { 'line-color': '#fff', 'line-width': byZoom(5, 9) } },
      {
        id: 'lifts', type: 'line', source: 'lifts',
        paint: { 'line-blur': EDGE / 2, 'line-color': LIFT_COLOUR, 'line-width': byZoom(3, 5), 'line-dasharray': [2, 1] },
      },
      directions(RUN, 90),
      ...routeLayers(PICKED),
      directions(PICKED, 90, true),
      // The background's names go over the runs, or the runs would hide them. The app's own names come first where they clash.
      ...background.filter((layer) => layer.type === 'symbol'),
      ACCURACY_LAYER,
      {
        id: 'run-names', type: 'symbol', source: 'runs', minzoom: 13.5,
        layout: { 'text-pitch-alignment': 'viewport',
          'symbol-placement': 'line', 'symbol-spacing': 400,
          'text-field': ['get', 'name'], 'text-font': FONT, 'text-size': 14,
        },
        paint: { ...RUN_NAME },
      },
      {
        id: 'lift-names', type: 'symbol', source: 'lifts',
        layout: { 'text-pitch-alignment': 'viewport', 'symbol-placement': 'line-center', 'text-field': ['get', 'name'], 'text-font': FONT, 'text-size': 13, 'text-transform': 'uppercase', 'text-letter-spacing': 0.08 },
        paint: { 'text-color': LIFT_COLOUR, ...GLOW },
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
  const view = createScaleView(container, pack, up, realStyle(pack, heights), tiltable(pack, heights))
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
      pack.baseMaps.forEach((each, i) => view.showLayers(baseLayers(each, pack.baseMaps), i === base))
      shade()
    },
  }
}
