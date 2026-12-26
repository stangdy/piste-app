import type { Feature, FeatureCollection, GeoJsonProperties, Geometry } from 'geojson'
import type { ExpressionSpecification, GeoJSONSourceSpecification, LayerSpecification } from 'maplibre-gl'
import type { Difficulty } from '../../core/graph.ts'
import type { ResortPack } from '../../core/resort.ts'
import type { Piece } from '../../core/route.ts'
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

/**
 * How a run is drawn on the maps, as Apple Maps draws a route: a lighter middle with a thin, darker edge of the same
 * colour, and its name in white on that dark. Anywhere else, a run's colour is the one above.
 */
const MIDDLES: Record<Difficulty, string> = { novice: '#3fbf60', easy: '#4794fb', intermediate: '#fb5a55', advanced: '#4a4c55' }
const EDGES: Record<Difficulty, string> = { novice: '#177a36', easy: '#1d49d6', intermediate: '#b3131f', advanced: '#08090c' }
const shaded = (colours: Record<Difficulty, string>, ungraded: string) =>
  ['match', ['get', 'difficulty'], ...Object.entries(colours).flat(), ungraded] as unknown as ExpressionSpecification
export const RUN_MIDDLE = shaded(MIDDLES, '#ffab33')
export const RUN_EDGE = shaded(EDGES, '#b86a00')
export const RUN_NAME = { 'text-color': '#fff', 'text-halo-color': RUN_EDGE, 'text-halo-width': 1.8 } as const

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
    return [feature({ type: 'LineString', coordinates: edge.path.map(position) }, { name, difficulty, oneWay, line: edge.line })]
  })
}

/** The resort's own features, shared by both views. */
export function resortSources(pack: ResortPack): Record<string, GeoJSONSourceSpecification> {
  // Each lift's own two, so that a lift greyed back for being too hard greys its ends too; where a lift
  // within reach shares an end, its circle still shows in full.
  const stations = pack.graph.edges
    .filter((edge) => edge.kind === 'lift')
    .flatMap((lift) => {
      const type = (lift.name && pack.liftStyles[lift.name]?.type) || 'chair'
      return [{ at: lift.path[0]!, foot: true, type, line: lift.line }, { at: lift.path.at(-1)!, foot: false, type, line: lift.line }]
    })
  return {
    areas: geojson(
      pack.areas.map(({ ring, difficulty }) =>
        feature({ type: 'Polygon', coordinates: [ring.map(position)] }, { difficulty }),
      ),
    ),
    runs: geojson(linesOf(pack, 'run')),
    lifts: geojson(linesOf(pack, 'lift')),
    stations: geojson(stations.map(({ at, ...about }) => feature({ type: 'Point', coordinates: position(at) }, about))),
    places: geojson(
      pack.places.map(({ kind, name, at }) => feature({ type: 'Point', coordinates: position(at) }, { kind, name })),
    ),
    path: geojson([]),
    route: geojson([]),
    // Measured along its length, for a glow to run from start to finish.
    'route-glow': { ...geojson([]), lineMetrics: true },
    accuracy: geojson([]),
  }
}

/** A size that grows with zoom: the first value at zoom 12, the second at zoom 16. */
export const byZoom = (far: number, near: number): ExpressionSpecification =>
  ['interpolate', ['linear'], ['zoom'], 12, far, 16, near]

/** What the route source holds. The way ahead comes last, so that it stays on top where a route crosses itself. */
export const routeFeatures = (ahead: Piece[], done: LatLon[][]): FeatureCollection =>
  collection([
    ...done.map((path) => feature({ type: 'LineString', coordinates: path.map(position) }, { done: true })),
    ...ahead.map(({ path, kind, name, difficulty }) => feature({ type: 'LineString', coordinates: path.map(position) }, { done: false, kind, name, difficulty })),
  ])

/** Grows like the ground itself when zooming in: the first value at zoom 13, the second at zoom 17. */
export const growing = (far: number, near: number): ExpressionSpecification => ['interpolate', ['exponential', 1.6], ['zoom'], 13, far, 17, near]
/** A line's width far out and close in, and how it gets from one to the other. */
export type Width = [grow: typeof byZoom, far: number, near: number]

/** A lift's part of a route, drawn as its runs are. */
const LIFT_MIDDLE = '#8b4fc0'
const LIFT_EDGE = '#45106e'
const IS_LIFT: ExpressionSpecification = ['==', ['get', 'kind'], 'lift']

/**
 * The route, or the run or lift they picked: drawn as any run is, a little wider, with a soft glow of its own colour,
 * while the rest of the map fades. Once covered, it turns grey, and glows no more.
 */
export const routeLayers = ([grow, far, near]: Width): LayerSpecification[] => {
  const layout = { 'line-cap': 'round', 'line-join': 'round' } as const
  const paintOf = (done: string, lift: string, run: ExpressionSpecification) => ['case', ['get', 'done'], done, IS_LIFT, lift, run] as unknown as ExpressionSpecification
  return [
    { id: 'route-halo', type: 'line', source: 'route', layout, filter: ['!', ['get', 'done']], paint: { 'line-color': paintOf('#a9b2bd', LIFT_MIDDLE, RUN_MIDDLE), 'line-opacity': 0.55, 'line-width': grow(far * 4.5, near * 3.7), 'line-blur': grow(far * 2, near * 1.7) } },
    { id: 'route-casing', type: 'line', source: 'route', layout, paint: { 'line-blur': EDGE / 2, 'line-color': paintOf('#6d7783', LIFT_EDGE, RUN_EDGE), 'line-width': grow(far + 2.4, near + 4) } },
    { id: 'route', type: 'line', source: 'route', layout, paint: { 'line-blur': EDGE / 2, 'line-color': paintOf('#a9b2bd', LIFT_MIDDLE, RUN_MIDDLE), 'line-width': grow(far, near) } },
    { id: 'route-glow', type: 'line', source: 'route-glow', layout, paint: { 'line-width': grow(far, near), 'line-blur': 2, 'line-gradient': glowAt(-1) } },
  ]
}

/** How far behind its brightest point a glow fades out, and how sharply its front ends, as shares of the route. */
const GLOW_TAIL = 0.3
const GLOW_FRONT = 0.02
/** A glow along a route, brightest at `head` (0 at the start, 1 at the finish), fading out behind. */
export function glowAt(head: number): ExpressionSpecification {
  const tail = head - GLOW_TAIL
  const strength = (x: number) => (x < tail || x > head + GLOW_FRONT ? 0 : x <= head ? (x - tail) / GLOW_TAIL : 1 - (x - head) / GLOW_FRONT)
  const stops = [...new Set([0, tail, head, head + GLOW_FRONT, 1].map((x) => Math.min(1, Math.max(0, x))))].sort((a, b) => a - b)
  return ['interpolate', ['linear'], ['line-progress'], ...stops.flatMap((x) => [x, `rgba(255, 255, 255, ${(0.95 * strength(x)).toFixed(3)})`])] as ExpressionSpecification
}

/** Goes over every other name: on the line, as the runs' own are. Lifts keep their capitals, as `lift-names` has them. */
export const ROUTE_NAMES = (far: number, near: number): LayerSpecification => ({
  id: 'route-names', type: 'symbol', source: 'route', minzoom: 13, filter: ['!', ['get', 'done']],
  layout: { 'text-pitch-alignment': 'viewport', 'symbol-placement': 'line', 'symbol-spacing': 300, 'text-field': ['coalesce', ['get', 'name'], ''], 'text-font': FONT, 'text-size': byZoom(far, near),
    'text-transform': ['case', IS_LIFT, 'uppercase', 'none'], 'text-letter-spacing': ['case', IS_LIFT, 0.08, 0] },
  paint: { ...RUN_NAME, 'text-halo-color': ['case', IS_LIFT, LIFT_EDGE, RUN_EDGE] as unknown as ExpressionSpecification },
})

/**
 * A pixel of softening along the edges of runs and lifts. In 3D the map draws them onto the ground
 * as pictures, and their hard edges show as steps; softened, they look smooth.
 */
export const EDGE = 1

/** How much of each of these stays while a route is shown, so that the route stands out. */
const SHARES: Record<string, number> = {
  drawing: 0.45, terrain: 0.7, far: 0.7, areas: 0.4, 'runs-casing': 0.3, runs: 0.35, 'lifts-casing': 0.3, lifts: 0.35, stations: 0.45, 'stations-far': 0.45, 'lift-badges': 0.45,
  restaurants: 0.5, 'run-directions': 0.4, 'peak-marks': 0.6, 'peak-names': 0.6, 'run-names': 0.5, 'lift-names': 0.5,
}
export const stepBack = (layers: LayerSpecification[]): LayerSpecification[] =>
  layers.map((layer) => withinReach(layer.id in SHARES ? { ...layer, metadata: { share: SHARES[layer.id] } } : layer))

/**
 * Runs harder than they ski, and lifts that lead only to such runs, are greyed back like this.
 * The map's global state holds how hard they ski and which lifts those are.
 */
const OUT_OF_REACH = 0.3
const RANKED: ExpressionSpecification = ['match', ['get', 'difficulty'], 'novice', 0, 'easy', 1, 'intermediate', 2, 'advanced', 3, -1]
const BEYOND: Record<string, ExpressionSpecification> = {
  runs: ['>', RANKED, ['global-state', 'hardest']],
  lifts: ['in', ['get', 'line'], ['global-state', 'beyond']],
  stations: ['in', ['get', 'line'], ['global-state', 'beyond']],
}
/** Until told otherwise, nothing is out of reach. */
export const REACH_STATE = { hardest: { default: 3 }, beyond: { default: [] as number[] } }

function withinReach(layer: LayerSpecification): LayerSpecification {
  const beyond = 'source' in layer && typeof layer.source === 'string' ? BEYOND[layer.source] : undefined
  if (!beyond) return layer
  const paint: Record<string, unknown> = { ...(layer.paint ?? {}) }
  for (const name of OPACITIES[layer.type] ?? []) {
    const usual = paint[name] ?? 1
    // Opacities that change with zoom must stay as they are: the map allows zoom only on the outside.
    if (typeof usual === 'number') paint[name] = ['case', beyond, usual * OUT_OF_REACH, usual]
  }
  return { ...layer, paint } as LayerSpecification
}
type Opacity = `${'line' | 'fill' | 'text' | 'icon' | 'raster' | 'circle' | 'circle-stroke'}-opacity`
const OPACITIES: Partial<Record<LayerSpecification['type'], Opacity[]>> = {
  line: ['line-opacity'], fill: ['fill-opacity'], symbol: ['text-opacity', 'icon-opacity'], raster: ['raster-opacity'], circle: ['circle-opacity', 'circle-stroke-opacity'],
}
/** What to change to fade a layer, or bring it back. Empty for layers that never fade. */
export function fadeOf(layer: LayerSpecification, faded: boolean): [property: Opacity, value: number | ExpressionSpecification][] {
  const share = (layer.metadata as { share?: number } | undefined)?.share
  if (share === undefined) return []
  return (OPACITIES[layer.type] ?? []).map((name) => {
    const usual = (layer.paint as Record<string, number | ExpressionSpecification> | undefined)?.[name] ?? 1
    return [name, !faded ? usual : typeof usual === 'number' ? usual * share : (['*', share, usual] as ExpressionSpecification)]
  })
}

/** A soft glow under the run or lift they are on, as Apple Maps marks a chosen street: no hard edge. */
export const pathLayers = (far: number, near: number): LayerSpecification[] => {
  const layout = { 'line-cap': 'round', 'line-join': 'round' } as const
  return [
    { id: 'path-edge', type: 'line', source: 'path', layout, paint: { 'line-color': '#fff', 'line-opacity': 0.6, 'line-width': byZoom(far + 2, near + 3), 'line-blur': 2 } },
    { id: 'path', type: 'line', source: 'path', layout, paint: { 'line-color': '#7cc0ff', 'line-opacity': 0.55, 'line-width': byZoom(far, near), 'line-blur': 3 } },
  ]
}

/** The arrow's picture, and how far across a line it reaches at its full size. Pixels. */
export const ARROW = 'arrow'
const ARROW_ACROSS = 32
/** How much of the lighter middle of a line an arrow takes up: never its darker edge. */
const ARROW_SHARE = 0.86

/** A plain chevron pointing along the line, in the very middle of its picture. Drawn here, so that it needs no download. */
export function drawArrow(): ImageData {
  const [wide, tall, stroke] = [48, 2 * ARROW_ACROSS, 11]
  const canvas = Object.assign(document.createElement('canvas'), { width: wide, height: tall })
  const pen = canvas.getContext('2d')!
  Object.assign(pen, { strokeStyle: '#fff', lineWidth: stroke, lineCap: 'round', lineJoin: 'round' })
  const reach = (tall - stroke) / 2
  pen.moveTo((wide - reach) / 2, stroke / 2)
  pen.lineTo((wide + reach) / 2, tall / 2)
  pen.lineTo((wide - reach) / 2, tall - stroke / 2)
  pen.stroke()
  return pen.getImageData(0, 0, wide, tall)
}

/**
 * Small, soft arrows down the middle of a line this wide. Runs are stored downhill, so arrows along the line point the
 * way to ski.
 */
export const directions = ([grow, far, near]: Width, apart: number, onRoute = false): LayerSpecification => ({
  id: onRoute ? 'route-directions' : 'run-directions', type: 'symbol', source: onRoute ? 'route' : 'runs', minzoom: 14,
  // Level connections are skied both ways, but a route has only one.
  filter: onRoute ? ['all', ['!', ['get', 'done']], ['!=', ['get', 'kind'], 'lift']] : ['get', 'oneWay'],
  layout: {
    'symbol-placement': 'line', 'symbol-spacing': apart,
    'icon-image': ARROW, 'icon-size': grow((far * ARROW_SHARE) / ARROW_ACROSS, (near * ARROW_SHARE) / ARROW_ACROSS),
    // Lying on the ground, as the line does.
    'icon-rotation-alignment': 'map', 'icon-pitch-alignment': 'map', 'icon-keep-upright': false,
    'icon-allow-overlap': true, 'icon-ignore-placement': true,
  },
  paint: { 'icon-opacity': 0.8 },
})

export const ACCURACY_LAYER: LayerSpecification = {
  id: 'accuracy', type: 'fill', source: 'accuracy',
  paint: { 'fill-color': '#0a84ff', 'fill-opacity': 0.2 },
}

/** The phone's own font, as its apps use (San Francisco on an iPhone, Roboto on Android): no font server is set, so labels work offline. */
export const FONT = ['system-ui']

/** As Apple Maps: a thin, soft white glow round dark words, rather than a hard outline. */
export const GLOW = { 'text-halo-color': 'rgba(255, 255, 255, 0.85)', 'text-halo-width': 1.6, 'text-halo-blur': 1 } as const
