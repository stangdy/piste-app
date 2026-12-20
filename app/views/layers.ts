import type { Feature, FeatureCollection, GeoJsonProperties, Geometry } from 'geojson'
import type { ExpressionSpecification, GeoJSONSourceSpecification, LayerSpecification } from 'maplibre-gl'
import type { Difficulty } from '../../core/graph.ts'
import type { ResortPack } from '../../core/resort.ts'
import type { LatLon } from '../../core/types.ts'

/** Standard European run colours. */
export const COLOURS: Record<Difficulty, string> = {
  novice: '#1a9c3c',
  easy: '#1667e0',
  intermediate: '#e0202b',
  advanced: '#111111',
}
export const UNGRADED = '#f59e0b'
export const LIFT_COLOUR = '#5b1a8b'
export const RUN_COLOUR = [
  'match', ['get', 'difficulty'],
  ...Object.entries(COLOURS).flat(),
  UNGRADED,
] as unknown as ExpressionSpecification

export const position = (p: LatLon): [number, number] => [p.lon, p.lat]

export const feature = (geometry: Geometry, properties: GeoJsonProperties = {}): Feature => ({
  type: 'Feature',
  geometry,
  properties,
})
const collection = (features: Feature[]): FeatureCollection => ({ type: 'FeatureCollection', features })
const geojson = (features: Feature[]): GeoJSONSourceSpecification => ({ type: 'geojson', data: collection(features) })

function linesOf(pack: ResortPack, kind: 'lift' | 'run'): Feature[] {
  // Level connections appear once per direction; draw them once.
  const seen = new Set<string>()
  const ways = new Set(pack.graph.edges.map((edge) => `${edge.line}:${edge.from}:${edge.to}`))
  return pack.graph.edges.flatMap((edge) => {
    const key = `${edge.line}:${Math.min(edge.from, edge.to)}:${Math.max(edge.from, edge.to)}`
    if (edge.kind !== kind || seen.has(key)) return []
    seen.add(key)
    const { name, difficulty } = edge
    const oneWay = !ways.has(`${edge.line}:${edge.to}:${edge.from}`)
    return [feature({ type: 'LineString', coordinates: edge.path.map(position) }, { name, difficulty, oneWay })]
  })
}

/** The resort's own features, shared by both views. */
export function resortSources(pack: ResortPack): Record<string, GeoJSONSourceSpecification> {
  const stations = pack.graph.edges
    .filter((edge) => edge.kind === 'lift')
    .flatMap((lift) => [lift.path[0]!, lift.path.at(-1)!])
  return {
    areas: geojson(
      pack.areas.map(({ ring, difficulty }) =>
        feature({ type: 'Polygon', coordinates: [ring.map(position)] }, { difficulty }),
      ),
    ),
    runs: geojson(linesOf(pack, 'run')),
    lifts: geojson(linesOf(pack, 'lift')),
    stations: geojson(stations.map((p) => feature({ type: 'Point', coordinates: position(p) }))),
    places: geojson(
      pack.places.map(({ kind, name, at }) => feature({ type: 'Point', coordinates: position(at) }, { kind, name })),
    ),
    path: geojson([]),
    accuracy: geojson([]),
  }
}

/** A size that grows with zoom: the first value at zoom 12, the second at zoom 16. */
export const byZoom = (far: number, near: number): ExpressionSpecification =>
  ['interpolate', ['linear'], ['zoom'], 12, far, 16, near]

const ifDone = (done: string, ahead: string): ExpressionSpecification => ['case', ['get', 'done'], done, ahead]
/** The part of a route already covered is grey, and the rest bright. */
export const PATH_COLOUR = ifDone('#9aa4b0', '#ffd60a')
export const PATH_EDGE = ifDone('#5c6672', '#0a1628')

/** What the highlight source holds. The way ahead comes last, so that it stays on top where a route crosses itself. */
export const pathFeatures = (ahead: LatLon[][], done: LatLon[][]): FeatureCollection =>
  collection([done, ahead].map((lines) => feature({ type: 'MultiLineString', coordinates: lines.map((line) => line.map(position)) }, { done: lines === done })))

/** A highlighter stroke under the run or route that matters now. Dark edges keep it clear on snow. */
export const pathLayers = (far: number, near: number): LayerSpecification[] => {
  const layout = { 'line-cap': 'round', 'line-join': 'round' } as const
  return [
    { id: 'path-edge', type: 'line', source: 'path', layout, paint: { 'line-color': PATH_EDGE, 'line-width': byZoom(far + 3, near + 4) } },
    { id: 'path', type: 'line', source: 'path', layout, paint: { 'line-color': PATH_COLOUR, 'line-width': byZoom(far, near) } },
  ]
}

/** Small arrows in the runs. They are stored downhill, so arrows along the line point the way to ski. */
export const directions = (far: number, near: number, apart: number, edge: number): LayerSpecification => ({
  id: 'run-directions', type: 'symbol', source: 'runs', minzoom: 14,
  // Level connections are skied both ways.
  filter: ['get', 'oneWay'],
  layout: {
    'symbol-placement': 'line', 'symbol-spacing': apart,
    'text-field': '›', 'text-font': FONT, 'text-size': byZoom(far, near), 'text-keep-upright': false,
    'text-allow-overlap': true, 'text-ignore-placement': true,
  },
  // Where the line is thinner than the arrow, an edge in the run's colour keeps it readable.
  paint: { 'text-color': '#fff', 'text-halo-color': RUN_COLOUR, 'text-halo-width': edge },
})

export const ACCURACY_LAYER: LayerSpecification = {
  id: 'accuracy', type: 'fill', source: 'accuracy',
  paint: { 'fill-color': '#0a84ff', 'fill-opacity': 0.2 },
}

/** The phone's own fonts: no font server is set, so labels work offline. */
export const FONT = ['sans-serif']
