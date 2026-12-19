import type { Feature, FeatureCollection, GeoJsonProperties, Geometry } from 'geojson'
import { Map, Marker, setWorkerUrl, type ExpressionSpecification, type GeoJSONSource } from 'maplibre-gl'
import 'maplibre-gl/dist/maplibre-gl.css'
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url'
import { circle } from '../../core/geo.ts'
import type { Difficulty } from '../../core/graph.ts'
import type { ResortPack } from '../../core/resort.ts'
import type { Fix, LatLon } from '../../core/types.ts'

// Bundled with the app so that the map also works offline.
setWorkerUrl(workerUrl)

/** Standard European run colours. */
const COLOURS: Record<Difficulty, string> = {
  novice: '#1a9c3c',
  easy: '#1667e0',
  intermediate: '#e0202b',
  advanced: '#111111',
}
const UNGRADED = '#f59e0b'
const LIFT = '#5b1a8b'
const RUN_COLOUR = [
  'match', ['get', 'difficulty'],
  ...Object.entries(COLOURS).flat(),
  UNGRADED,
] as unknown as ExpressionSpecification

const FOLLOW_ZOOM = 15

export interface RealMap {
  showBase(id: string): void
  showPosition(fix: Fix): void
  /** Keeps the position centred until the user moves the map. */
  follow(on: boolean): void
}

const position = (p: LatLon): [number, number] => [p.lon, p.lat]

const feature = (geometry: Geometry, properties: GeoJsonProperties = {}): Feature => ({
  type: 'Feature',
  geometry,
  properties,
})
const collection = (features: Feature[]): FeatureCollection => ({ type: 'FeatureCollection', features })

function linesOf(pack: ResortPack, kind: 'lift' | 'run') {
  // Level connections appear once per direction; draw them once.
  const edges = pack.graph.edges.filter((edge) => edge.kind === kind)
  const seen = new Set<string>()
  return collection(
    edges.flatMap((edge) => {
      const key = `${edge.line}:${Math.min(edge.from, edge.to)}:${Math.max(edge.from, edge.to)}`
      if (seen.has(key)) return []
      seen.add(key)
      const { name, difficulty } = edge
      return [feature({ type: 'LineString', coordinates: edge.path.map(position) }, { name, difficulty })]
    }),
  )
}

export function createRealMap(container: HTMLElement, pack: ResortPack, onUserMove: () => void): RealMap {
  const [south, west, north, east] = pack.bbox
  const lines = pack.graph.edges.flatMap((edge) => edge.path)
  const lats = lines.map((p) => p.lat)
  const lons = lines.map((p) => p.lon)

  const map = new Map({
    container,
    bounds: [Math.min(...lons), Math.min(...lats), Math.max(...lons), Math.max(...lats)],
    fitBoundsOptions: { padding: { top: 90, bottom: 150, left: 24, right: 24 } },
    // A little room around the resort, so its edges can be centred.
    maxBounds: [west - 0.1, south - 0.1, east + 0.1, north + 0.1],
    maxZoom: 19,
    dragRotate: false,
    pitchWithRotate: false,
    // The app shows its own credits, clear of the controls.
    attributionControl: false,
    style: {
      version: 8,
      sources: {
        ...Object.fromEntries(
          pack.baseMaps.map((base) => [
            `base-${base.id}`,
            { type: 'raster', tiles: [base.tiles], tileSize: 256, maxzoom: base.maxZoom },
          ]),
        ),
        areas: {
          type: 'geojson',
          data: collection(
            pack.areas.map(({ ring, difficulty }) =>
              feature({ type: 'Polygon', coordinates: [ring.map(position)] }, { difficulty }),
            ),
          ),
        },
        runs: { type: 'geojson', data: linesOf(pack, 'run') },
        lifts: { type: 'geojson', data: linesOf(pack, 'lift') },
        accuracy: { type: 'geojson', data: collection([]) },
      },
      layers: [
        { id: 'background', type: 'background', paint: { 'background-color': '#dfe6ea' } },
        ...pack.baseMaps.map((base, i) => ({
          id: `base-${base.id}`,
          type: 'raster' as const,
          source: `base-${base.id}`,
          layout: { visibility: i === 0 ? ('visible' as const) : ('none' as const) },
        })),
        { id: 'areas', type: 'fill', source: 'areas', paint: { 'fill-color': RUN_COLOUR, 'fill-opacity': 0.22 } },
        {
          id: 'runs-casing', type: 'line', source: 'runs',
          layout: { 'line-cap': 'round', 'line-join': 'round' },
          paint: { 'line-color': '#fff', 'line-width': ['interpolate', ['linear'], ['zoom'], 12, 4, 16, 10] },
        },
        {
          id: 'runs', type: 'line', source: 'runs',
          layout: { 'line-cap': 'round', 'line-join': 'round' },
          paint: { 'line-color': RUN_COLOUR, 'line-width': ['interpolate', ['linear'], ['zoom'], 12, 2.5, 16, 6] },
        },
        {
          id: 'lifts-casing', type: 'line', source: 'lifts',
          paint: { 'line-color': '#fff', 'line-width': ['interpolate', ['linear'], ['zoom'], 12, 5, 16, 9] },
        },
        {
          id: 'lifts', type: 'line', source: 'lifts',
          paint: {
            'line-color': LIFT,
            'line-width': ['interpolate', ['linear'], ['zoom'], 12, 3, 16, 5],
            'line-dasharray': [2, 1],
          },
        },
        { id: 'accuracy', type: 'fill', source: 'accuracy', paint: { 'fill-color': '#0a84ff', 'fill-opacity': 0.2 } },
        // No glyph server is set, so labels use the phone's own fonts and work offline.
        {
          id: 'run-names', type: 'symbol', source: 'runs', minzoom: 13.5,
          layout: {
            'symbol-placement': 'line', 'symbol-spacing': 400,
            'text-field': ['get', 'name'], 'text-font': ['sans-serif'], 'text-size': 14,
          },
          paint: { 'text-color': RUN_COLOUR, 'text-halo-color': '#fff', 'text-halo-width': 2.5 },
        },
        {
          id: 'lift-names', type: 'symbol', source: 'lifts',
          layout: {
            'symbol-placement': 'line-center',
            'text-field': ['get', 'name'], 'text-font': ['sans-serif'], 'text-size': 16,
          },
          paint: { 'text-color': LIFT, 'text-halo-color': '#fff', 'text-halo-width': 2.5 },
        },
      ],
    },
  })
  map.touchZoomRotate.disableRotation()

  const dot = document.createElement('div')
  dot.className = 'position-dot'
  dot.setAttribute('role', 'img')
  dot.setAttribute('aria-label', 'Your position')
  const marker = new Marker({ element: dot })

  let latest: Fix | null = null
  let following = false
  let drawAccuracy = () => {}
  map.once('load', () => {
    drawAccuracy = () => {
      if (!latest) return
      const ring = circle(latest, latest.accuracy).map(position)
      map.getSource<GeoJSONSource>('accuracy')!.setData(feature({ type: 'Polygon', coordinates: [ring] }))
    }
    drawAccuracy()
    container.dataset['ready'] = ''
  })

  // Only gestures carry an original event; moves made by the app do not.
  map.on('movestart', (event) => {
    if (!event.originalEvent || !following) return
    following = false
    onUserMove()
  })

  const centre = () => {
    if (!latest) return
    map.easeTo({ center: position(latest), zoom: Math.max(map.getZoom(), FOLLOW_ZOOM), duration: 500 })
  }

  return {
    showBase(id) {
      for (const base of pack.baseMaps) {
        map.setLayoutProperty(`base-${base.id}`, 'visibility', base.id === id ? 'visible' : 'none')
      }
    },
    showPosition(fix) {
      if (!latest) marker.setLngLat(position(fix)).addTo(map)
      latest = fix
      marker.setLngLat(position(fix))
      drawAccuracy()
      if (following) centre()
    },
    follow(on) {
      following = on
      if (on) centre()
    },
  }
}
