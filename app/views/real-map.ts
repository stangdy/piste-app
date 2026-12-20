import type { LayerSpecification, StyleSpecification } from 'maplibre-gl'
import type { BaseMap, ResortPack } from '../../core/resort.ts'
import planIgn from '../../styles/plan-ign.json'
import { ACCURACY_LAYER, pathLayers, byZoom, FONT, LIFT_COLOUR, resortSources, RUN_COLOUR } from './layers.ts'
import { createScaleView, type MapView } from './map-view.ts'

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

export const baseLayers = (base: BaseMap): string[] => layersOf(base).map((layer) => layer.id)

/** Satellite or topo, with runs and lifts drawn on top. */
export function realStyle(pack: ResortPack): StyleSpecification {
  const round = { 'line-cap': 'round', 'line-join': 'round' } as const
  const background = pack.baseMaps.flatMap((base, i) =>
    layersOf(base).map((layer) => ({ ...layer, layout: { ...layer.layout, visibility: i === 0 ? 'visible' : 'none' } }) as LayerSpecification),
  )
  return {
    version: 8,
    sources: {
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
    layers: [
      { id: 'background', type: 'background', paint: { 'background-color': '#dfe6ea' } },
      ...background.filter((layer) => layer.type !== 'symbol'),
      { id: 'areas', type: 'fill', source: 'areas', paint: { 'fill-color': RUN_COLOUR, 'fill-opacity': 0.22 } },
      ...pathLayers(11, 20),
      { id: 'runs-casing', type: 'line', source: 'runs', layout: round, paint: { 'line-color': '#fff', 'line-width': byZoom(4, 10) } },
      { id: 'runs', type: 'line', source: 'runs', layout: round, paint: { 'line-color': RUN_COLOUR, 'line-width': byZoom(2.5, 6) } },
      { id: 'lifts-casing', type: 'line', source: 'lifts', paint: { 'line-color': '#fff', 'line-width': byZoom(5, 9) } },
      {
        id: 'lifts', type: 'line', source: 'lifts',
        paint: { 'line-color': LIFT_COLOUR, 'line-width': byZoom(3, 5), 'line-dasharray': [2, 1] },
      },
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
    ],
  }
}

export const createRealMap = (container: HTMLElement, pack: ResortPack): MapView => createScaleView(container, pack, realStyle(pack))
