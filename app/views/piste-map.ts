import type { CircleLayerSpecification, ExpressionSpecification } from 'maplibre-gl'
import { farBox } from '../../core/far.ts'
import type { ResortPack } from '../../core/resort.ts'
import type { Scenery } from '../../core/scenery.ts'
import { ACCURACY_LAYER, directions, EDGE, pathLayers, byZoom, growing, ROUTE_NAMES, routeLayers, stepBack, FONT, GLOW, LIFT_COLOUR, resortSources, RUN_EDGE, RUN_MIDDLE, RUN_NAME, type Width } from './layers.ts'
import type { Heights } from '../resorts.ts'
import { badgeName, TOILETS, type Badge } from './badges.ts'
import { heightSource, SKY, tiltable } from './heights.ts'
import { createScaleView, type MapView } from './map-view.ts'
import { createScenery } from './scenery.ts'

/** The plainer mountains all around, which show only when leaning back. */
const SHADE = 'shade'
const CABLE_COLOUR = '#23262f'
/** Nearer than this, a lift's foot has a badge; further out, there would be too many. */
const BADGES_FROM = 13.3
const STOP_RING = '#7a35b5'

/** The layers that show where to eat, and the toilets. */
export const PLACE_LAYERS = ['restaurants']

const stops = (id: string, foot: boolean): CircleLayerSpecification => ({
  id, type: 'circle', source: 'stations', filter: ['==', ['get', 'foot'], foot],
  paint: { 'circle-radius': byZoom(1.8, 3.4), 'circle-color': '#fff', 'circle-stroke-color': STOP_RING, 'circle-stroke-width': byZoom(1.1, 1.9) },
})

export interface PisteMap extends MapView {
  /** Stands trees, buildings and working lifts on the map, or clears them away. */
  showScenery(scenery: Scenery | null): void
}

/** How wide the lighter middle of a run is, and of one they picked. */
const RUN: Width = [growing, 3, 9]
const PICKED: Width = [growing, 4.8, 14]

/**
 * A width in metres on the ground, so roads keep their true size against the land and the
 * cars on them at every zoom. Small roads are narrower. Zoom must come first, so the choice goes inside.
 */
const metresWide = (metres: number, latitude: number, small = 0.7): ExpressionSpecification => {
  const metresPerPixel = (zoom: number) => (40_075_017 * Math.cos((latitude * Math.PI) / 180)) / (512 * 2 ** zoom)
  const width = (zoom: number): ExpressionSpecification => ['case', ['get', 'main'], metres / metresPerPixel(zoom), (metres * small) / metresPerPixel(zoom)]
  return ['interpolate', ['exponential', 2], ['zoom'], 12, width(12), 22, width(22)]
}

/** The roads, for drawing. */
const roadLines = ({ roads }: ResortPack): GeoJSON.FeatureCollection => ({
  type: 'FeatureCollection',
  features: roads.map(({ main, path }) => ({
    type: 'Feature',
    properties: { main },
    geometry: { type: 'LineString', coordinates: Array.from({ length: path.length / 3 }, (_, i) => [path[i * 3 + 1]!, path[i * 3]!]) },
  })),
})

/** The app's own piste map: snowy mountain, runs, lifts and places. All of it works offline. */
export function createPisteMap(container: HTMLElement, pack: ResortPack, up: number, { terrainUrl, farUrl }: { terrainUrl: string; farUrl: string }, heights: Heights, smooth: boolean): PisteMap {
  const [south, west, north, east] = pack.terrain
  const latitude = (south + north) / 2
  const round = { 'line-cap': 'round', 'line-join': 'round' } as const
  const tiles = heightSource(heights)
  const [farSouth, farWest, farNorth, farEast] = farBox(pack.terrain)
  const view = createScaleView(container, pack, up, {
    version: 8,
    sky: SKY,
    sources: {
      heights: tiles,
      // The map library wants shading to have its own copy.
      [SHADE]: tiles,
      terrain: {
        type: 'image',
        url: terrainUrl,
        coordinates: [[west, north], [east, north], [east, south], [west, south]],
      },
      far: {
        type: 'image',
        url: farUrl,
        coordinates: [[farWest, farNorth], [farEast, farNorth], [farEast, farSouth], [farWest, farSouth]],
      },
      ...resortSources(pack),
      roads: { type: 'geojson', data: roadLines(pack) },
    },
    layers: stepBack([
      { id: 'background', type: 'background', paint: { 'background-color': '#eef2f6' } },
      {
        // Under the drawn ground, so that it shows only beyond it: the mountains carry on past the edge.
        id: SHADE, type: 'hillshade', source: SHADE,
        paint: { 'hillshade-shadow-color': '#6d8fc0', 'hillshade-highlight-color': '#fff', 'hillshade-exaggeration': 0.5 },
      },
      // The mountains around, drawn as the ski area is, only more roughly.
      { id: 'far', type: 'raster', source: 'far', paint: { 'raster-fade-duration': 0 } },
      { id: 'terrain', type: 'raster', source: 'terrain', paint: { 'raster-fade-duration': 0 } },
      // Ploughed roads: grey, with a soft edge of banked snow.
      {
        id: 'roads-casing', type: 'line', source: 'roads', layout: round, minzoom: 12,
        paint: { 'line-color': '#fff', 'line-opacity': 0.8, 'line-width': metresWide(13, latitude), 'line-blur': metresWide(2.5, latitude, 1) },
      },
      {
        id: 'roads', type: 'line', source: 'roads', layout: round, minzoom: 12,
        paint: { 'line-color': '#8e98a6', 'line-width': metresWide(7, latitude) },
      },
      { id: 'areas', type: 'fill', source: 'areas', paint: { 'fill-color': '#fff', 'fill-opacity': 0.55 } },
      ...pathLayers(8, 17),
      { id: 'runs-casing', type: 'line', source: 'runs', layout: round, paint: { 'line-blur': EDGE / 2, 'line-color': RUN_EDGE, 'line-width': growing(4.6, 11.6) } },
      { id: 'runs', type: 'line', source: 'runs', layout: round, paint: { 'line-blur': EDGE / 2, 'line-color': RUN_MIDDLE, 'line-width': growing(RUN[1], RUN[2]) } },
      { id: 'lifts-casing', type: 'line', source: 'lifts', paint: { 'line-color': '#fff', 'line-width': byZoom(3.5, 5) } },
      { id: 'lifts', type: 'line', source: 'lifts', paint: { 'line-blur': EDGE / 2, 'line-color': CABLE_COLOUR, 'line-width': byZoom(2, 2.5) } },
      ...routeLayers(PICKED),
      ACCURACY_LAYER,
      // What stands on the mountain goes here: over the lines, and under everything there is to read.
      directions(PICKED, 110, true),
      // Where a lift lets them off: a small dot, as a stop on Apple Maps. Far out, where it starts is one too.
      stops('stations', false),
      { ...stops('stations-far', true), maxzoom: BADGES_FROM },
      directions(RUN, 110),
      {
        id: 'restaurants', type: 'symbol', source: 'places', minzoom: 13.5,
        filter: ['in', ['get', 'kind'], ['literal', ['restaurant', 'toilets']]],
        layout: {
          // Where there is no room for all of them, some wait until the map is closer: they never pile up. Toilets first.
          'icon-image': ['match', ['get', 'kind'], 'toilets', badgeName('toilets'), badgeName('restaurant')],
          'icon-size': byZoom(0.6, 0.85), 'icon-padding': 0, 'symbol-sort-key': ['match', ['get', 'kind'], 'toilets', 0, 1],
          'text-field': ['step', ['zoom'], '', 14, ['get', 'name']], 'text-font': FONT, 'text-size': 13, 'text-optional': true,
          'text-variable-anchor': ['top', 'bottom', 'left', 'right'], 'text-radial-offset': 1,
        },
        paint: { 'text-color': ['match', ['get', 'kind'], 'toilets', TOILETS, '#9a3412'], ...GLOW },
      },
      // The mark stays on the summit, whatever room there is for its name, which goes underneath.
      {
        id: 'peak-marks', type: 'symbol', source: 'places', minzoom: 13.5,
        filter: ['in', ['get', 'kind'], ['literal', ['col', 'peak']]],
        layout: { 'text-field': '▲', 'text-font': FONT, 'text-size': 13, 'text-allow-overlap': true, 'text-ignore-placement': true, 'text-pitch-alignment': 'viewport' },
        paint: { 'text-color': '#37445a', ...GLOW },
      },
      {
        id: 'peak-names', type: 'symbol', source: 'places', minzoom: 13.5,
        filter: ['in', ['get', 'kind'], ['literal', ['col', 'peak']]],
        // Named like an old paper map: spaced capitals, set apart from the runs' and lifts' names.
        layout: {
          'text-field': ['upcase', ['get', 'name']], 'text-font': FONT, 'text-size': 13, 'text-letter-spacing': 0.22,
          'text-anchor': 'top', 'text-offset': [0, 0.8], 'text-max-width': 12,
        },
        paint: { 'text-color': '#28344a', ...GLOW },
      },
      {
        id: 'run-names', type: 'symbol', source: 'runs', minzoom: 13,
        layout: { 'text-pitch-alignment': 'viewport',
          // As Apple Maps names its roads: on the line itself, along its bends, again every so often, so a
          // name stays in sight as the map moves.
          'symbol-placement': 'line', 'symbol-spacing': 350, 'text-max-angle': 35,
          'text-field': ['get', 'name'], 'text-font': FONT, 'text-size': byZoom(11, 15),
        },
        paint: { ...RUN_NAME },
      },
      {
        id: 'lift-names', type: 'symbol', source: 'lifts',
        layout: { 'text-pitch-alignment': 'viewport',
          'symbol-placement': 'line-center',
          // In capitals, a little spaced, as Apple Maps names its roads: lifts stand apart from runs.
          'text-field': ['get', 'name'], 'text-font': FONT, 'text-size': byZoom(11, 14), 'text-transform': 'uppercase', 'text-letter-spacing': 0.08,
        },
        // Purple words with the same soft glow as the runs': easier to read than white on a purple band.
        paint: { 'text-color': LIFT_COLOUR, ...GLOW },
      },
      // Villages and hamlets, as Apple Maps names its towns: dark grey, larger than anything else, and placed
      // ahead of the runs' and lifts' names, which make room for them.
      {
        id: 'village-names', type: 'symbol', source: 'places', minzoom: 11,
        filter: ['==', ['get', 'kind'], 'settlement'],
        layout: {
          'text-field': ['get', 'name'], 'text-font': FONT, 'text-size': byZoom(14, 18), 'text-letter-spacing': 0.02,
          'text-max-width': 8, 'text-pitch-alignment': 'viewport', 'symbol-sort-key': 0,
          'text-variable-anchor': ['center', 'bottom', 'top', 'left', 'right'], 'text-radial-offset': 0.9,
        },
        paint: { 'text-color': '#3a3a3c', ...GLOW, 'text-halo-width': 2 },
      },
      // Where they get on, with a picture of the kind of lift. Always there, and other names and places make room for it.
      {
        id: 'lift-badges', type: 'symbol', source: 'stations', minzoom: BADGES_FROM, filter: ['get', 'foot'],
        layout: { 'icon-image': ['concat', badgeName('' as Badge), ['get', 'type']], 'icon-size': byZoom(0.6, 0.95), 'icon-allow-overlap': true, 'icon-padding': 0 },
      },
      ROUTE_NAMES(13, 19),
    ]),
  }, { ...tiltable(pack, heights), smooth, inside: pack.terrain })
  return {
    ...view,
    showScenery: (scenery) => view.showDrawing(scenery && createScenery(pack, scenery, 'heights')),
  }
}
