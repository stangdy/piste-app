import type { ResortPack } from '../../core/resort.ts'
import { ACCURACY_LAYER, pathLayers, byZoom, FONT, LIFT_COLOUR, resortSources, RUN_COLOUR } from './layers.ts'
import { createScaleView, type MapView } from './map-view.ts'

export const baseLayer = (id: string) => `base-${id}`

/** Satellite or topo, with runs and lifts drawn on top. */
export function createRealMap(container: HTMLElement, pack: ResortPack): MapView {
  const round = { 'line-cap': 'round', 'line-join': 'round' } as const
  return createScaleView(container, pack, {
    version: 8,
    sources: {
      ...Object.fromEntries(
        pack.baseMaps.map((base) => [
          baseLayer(base.id),
          { type: 'raster', tiles: [base.tiles], tileSize: 256, maxzoom: base.maxZoom },
        ]),
      ),
      ...resortSources(pack),
    },
    layers: [
      { id: 'background', type: 'background', paint: { 'background-color': '#dfe6ea' } },
      ...pack.baseMaps.map((base, i) => ({
        id: baseLayer(base.id),
        type: 'raster' as const,
        source: baseLayer(base.id),
        layout: { visibility: i === 0 ? ('visible' as const) : ('none' as const) },
      })),
      { id: 'areas', type: 'fill', source: 'areas', paint: { 'fill-color': RUN_COLOUR, 'fill-opacity': 0.22 } },
      ...pathLayers(11, 20),
      { id: 'runs-casing', type: 'line', source: 'runs', layout: round, paint: { 'line-color': '#fff', 'line-width': byZoom(4, 10) } },
      { id: 'runs', type: 'line', source: 'runs', layout: round, paint: { 'line-color': RUN_COLOUR, 'line-width': byZoom(2.5, 6) } },
      { id: 'lifts-casing', type: 'line', source: 'lifts', paint: { 'line-color': '#fff', 'line-width': byZoom(5, 9) } },
      {
        id: 'lifts', type: 'line', source: 'lifts',
        paint: { 'line-color': LIFT_COLOUR, 'line-width': byZoom(3, 5), 'line-dasharray': [2, 1] },
      },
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
  })
}
