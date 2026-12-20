import type { ResortPack } from '../../core/resort.ts'
import { ACCURACY_LAYER, pathLayers, byZoom, FONT, LIFT_COLOUR, resortSources, RUN_COLOUR } from './layers.ts'
import { createScaleView, type MapView } from './map-view.ts'

const BLACK = '#111'

/** The app's own piste map: shaded mountain, bold runs, lifts and places. All of it works offline. */
export function createPisteMap(container: HTMLElement, pack: ResortPack, terrainUrl: string): MapView {
  const [south, west, north, east] = pack.terrain
  const round = { 'line-cap': 'round', 'line-join': 'round' } as const
  return createScaleView(container, pack, {
    version: 8,
    sources: {
      terrain: {
        type: 'image',
        url: terrainUrl,
        coordinates: [[west, north], [east, north], [east, south], [west, south]],
      },
      ...resortSources(pack),
    },
    layers: [
      { id: 'background', type: 'background', paint: { 'background-color': '#dbe6ee' } },
      { id: 'terrain', type: 'raster', source: 'terrain', paint: { 'raster-fade-duration': 0 } },
      { id: 'areas', type: 'fill', source: 'areas', paint: { 'fill-color': '#fff', 'fill-opacity': 0.9 } },
      ...pathLayers(13, 30),
      { id: 'runs-casing', type: 'line', source: 'runs', layout: round, paint: { 'line-color': '#fff', 'line-width': byZoom(6, 18) } },
      { id: 'runs', type: 'line', source: 'runs', layout: round, paint: { 'line-color': RUN_COLOUR, 'line-width': byZoom(4, 13) } },
      { id: 'lifts-casing', type: 'line', source: 'lifts', paint: { 'line-color': '#fff', 'line-width': byZoom(5, 9) } },
      { id: 'lifts', type: 'line', source: 'lifts', paint: { 'line-color': BLACK, 'line-width': byZoom(2.5, 5) } },
      {
        id: 'stations', type: 'circle', source: 'stations',
        paint: {
          'circle-radius': byZoom(4, 9), 'circle-color': '#fff',
          'circle-stroke-color': BLACK, 'circle-stroke-width': byZoom(2, 4),
        },
      },
      {
        id: 'restaurants', type: 'circle', source: 'places', minzoom: 13.5,
        filter: ['==', ['get', 'kind'], 'restaurant'],
        paint: { 'circle-radius': 6, 'circle-color': '#c2410c', 'circle-stroke-color': '#fff', 'circle-stroke-width': 2 },
      },
      ACCURACY_LAYER,
      {
        // Runs are stored downhill, so arrows along the line point the way to ski.
        id: 'run-directions', type: 'symbol', source: 'runs', minzoom: 14,
        layout: {
          'symbol-placement': 'line', 'symbol-spacing': 110,
          'text-field': '›', 'text-font': FONT, 'text-size': byZoom(18, 36), 'text-keep-upright': false,
          'text-allow-overlap': true, 'text-ignore-placement': true,
        },
        paint: { 'text-color': '#fff' },
      },
      {
        id: 'place-names', type: 'symbol', source: 'places', minzoom: 14,
        filter: ['in', ['get', 'kind'], ['literal', ['restaurant', 'col', 'peak']]],
        layout: {
          'text-field': ['get', 'name'], 'text-font': FONT, 'text-size': 13,
          'text-variable-anchor': ['top', 'bottom', 'left', 'right'], 'text-radial-offset': 0.8,
        },
        paint: { 'text-color': '#7c2d12', 'text-halo-color': '#fff', 'text-halo-width': 2 },
      },
      {
        id: 'run-names', type: 'symbol', source: 'runs', minzoom: 13,
        layout: {
          'symbol-placement': 'line-center',
          'text-field': ['get', 'name'], 'text-font': FONT, 'text-size': byZoom(12, 18), 'text-offset': [0, -1],
        },
        paint: { 'text-color': RUN_COLOUR, 'text-halo-color': '#fff', 'text-halo-width': 3 },
      },
      {
        id: 'lift-names', type: 'symbol', source: 'lifts',
        layout: {
          'symbol-placement': 'line-center',
          'text-field': ['get', 'name'], 'text-font': FONT, 'text-size': byZoom(15, 20),
        },
        paint: { 'text-color': '#fff', 'text-halo-color': LIFT_COLOUR, 'text-halo-width': 4 },
      },
    ],
  })
}
