import { Map, Marker, setWorkerUrl, type GeoJSONSource, type PaddingOptions, type StyleSpecification } from 'maplibre-gl'
import 'maplibre-gl/dist/maplibre-gl.css'
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url'
import { circle } from '../../core/geo.ts'
import { normalise } from '../../core/heading.ts'
import type { Box, ResortPack } from '../../core/resort.ts'
import type { Fix, LatLon } from '../../core/types.ts'
import { feature, position } from './layers.ts'

// Bundled with the app so that the map also works offline.
setWorkerUrl(workerUrl)

export interface Camera {
  centre: LatLon
  zoom: number
  /** The compass direction at the top of the screen, or null for the view's own normal way up. */
  bearing: number | null
}
/** What a projection translates. Direction is simpler, and handled here. */
type Aim = Omit<Camera, 'bearing'>

/** One way of looking at the resort. The piste map and the real map are both one of these. */
export interface MapView {
  readonly container: HTMLElement
  camera(): Camera
  /** Moves there over this many milliseconds. */
  look(camera: Camera, over?: number): void
  /** Turns on the spot. */
  turn(bearing: Camera['bearing'], over?: number): void
  /** Where north is on screen now, in degrees clockwise from up. */
  north(): number
  showPosition(fix: Fix): void
  /** Points a beam from the position the way the user faces: degrees clockwise from north, or null to hide it. */
  showHeading(degrees: number | null): void
  /** Highlights a run, a lift or a route. An empty list clears it. */
  showPath(paths: LatLon[][]): void
  /** Names are left off in the small inset, where they would only be clutter. */
  showNames(on: boolean): void
  showLayers(ids: string[], on: boolean): void
  onMove(listener: (byUser: boolean) => void): void
  /** Call after the container changes size. */
  resize(): void
}

const MAX_ZOOM = 19
/** Let go within this many degrees of the normal way up, and the map straightens itself. */
const NEARLY_UPRIGHT = 7
const MARGIN = 0.1

/** As far as the map can be moved: a little beyond the resort, so its edges can be centred. */
export function surroundings({ bbox: [south, west, north, east] }: ResortPack): Box {
  return [south - MARGIN, west - MARGIN, north + MARGIN, east + MARGIN]
}

/** West, south, east, north, as the map library wants it. */
type Bounds = [number, number, number, number]

/** Translates between the real world and what a view shows. */
export interface Projection {
  toView(aim: Aim): Aim
  fromView(aim: Aim): Aim
  /** Where north points when the view is its normal way up, in degrees clockwise from up. */
  north: number
  /** Where to draw a position and its accuracy circle, or null if it is off the map. */
  dot(fix: Fix): { at: LatLon; radius: number } | null
  /** Which way a compass direction points in the view, from a spot in the real world. */
  direction(from: LatLon, degrees: number): number
  /** Where a line along runs and lifts is drawn. */
  line(path: LatLon[]): LatLon[]
}

export interface ViewOptions {
  style: StyleSpecification
  /** Shown when the view opens. */
  bounds: Bounds
  maxBounds: Bounds
  maxZoom: number
  padding: PaddingOptions
  projection: Projection
}

const TRUE_TO_LIFE: Projection = {
  toView: (aim) => aim,
  fromView: (aim) => aim,
  north: 0,
  dot: (fix) => ({ at: fix, radius: fix.accuracy }),
  direction: (_from, degrees) => degrees,
  line: (path) => path,
}

/** A view drawn to scale, opening on all the runs and lifts. */
export function createScaleView(container: HTMLElement, pack: ResortPack, style: StyleSpecification): MapView {
  const [south, west, north, east] = surroundings(pack)
  const points = pack.graph.edges.flatMap((edge) => edge.path)
  const lats = points.map((p) => p.lat)
  const lons = points.map((p) => p.lon)

  return createMapView(container, {
    style,
    bounds: [Math.min(...lons), Math.min(...lats), Math.max(...lons), Math.max(...lats)],
    maxBounds: [west, south, east, north],
    maxZoom: MAX_ZOOM,
    padding: { top: 150, bottom: 150, left: 24, right: 24 },
    projection: TRUE_TO_LIFE,
  })
}

export function createMapView(container: HTMLElement, options: ViewOptions): MapView {
  const { style, bounds, maxBounds, maxZoom, padding, projection } = options
  const map = new Map({
    container,
    style,
    bounds,
    fitBoundsOptions: { padding },
    maxBounds,
    maxZoom,
    dragRotate: false,
    pitchWithRotate: false,
    bearingSnap: NEARLY_UPRIGHT,
    // The app shows its own credits, clear of the controls.
    attributionControl: false,
  })
  map.touchPitch.disable()

  /** How far to turn the view itself, for a compass direction to be at the top. */
  const turnFor = (bearing: Camera['bearing']) => (bearing === null ? 0 : bearing + projection.north)
  const steady = (t: number) => t

  const you = document.createElement('div')
  you.className = 'you'
  you.setAttribute('role', 'img')
  you.setAttribute('aria-label', 'Your position')
  const beam = document.createElement('div')
  beam.className = 'beam'
  const dot = document.createElement('div')
  dot.className = 'position-dot'
  you.append(beam, dot)
  // Aligned with the map, so that the beam keeps pointing the right way when the map turns.
  const marker = new Marker({ element: you, rotationAlignment: 'map' })
  let placed = false
  let latest: Fix | null = null
  let heading: number | null = null
  const aimBeam = () => {
    beam.hidden = heading === null
    if (heading !== null && latest) marker.setRotation(projection.direction(latest, heading))
  }
  aimBeam()

  const loaded = new Promise<void>((resolve) => {
    map.once('load', () => {
      container.dataset['ready'] = ''
      resolve()
    })
  })
  let named = true
  const hidden = new Set(style.layers.filter((layer) => layer.layout?.visibility === 'none').map((layer) => layer.id))
  const showLayer = (id: string, on: boolean) =>
    void loaded.then(() => map.setLayoutProperty(id, 'visibility', on ? 'visible' : 'none'))

  return {
    container,
    showLayers(ids, on) {
      for (const id of ids) {
        if (on) hidden.delete(id)
        else hidden.add(id)
        const symbol = style.layers.find((layer) => layer.id === id)?.type === 'symbol'
        showLayer(id, on && (named || !symbol))
      }
    },
    camera() {
      const { lat, lng } = map.getCenter()
      const turned = map.getBearing()
      return {
        ...projection.fromView({ centre: { lat, lon: lng }, zoom: map.getZoom() }),
        bearing: Math.abs(turned) < NEARLY_UPRIGHT ? null : normalise(turned - projection.north),
      }
    },
    look(camera, over = 0) {
      const { centre, zoom } = projection.toView(camera)
      const target = { center: position(centre), zoom: Math.min(zoom, maxZoom), bearing: turnFor(camera.bearing) }
      if (over) map.easeTo({ ...target, duration: over, easing: steady })
      else map.jumpTo(target)
    },
    turn(bearing, over = 0) {
      if (over) map.easeTo({ bearing: turnFor(bearing), duration: over, easing: steady })
      else map.jumpTo({ bearing: turnFor(bearing) })
    },
    north: () => normalise(projection.north - map.getBearing()),
    showPosition(fix) {
      latest = fix
      aimBeam()
      const dot = projection.dot(fix)
      if (dot) marker.setLngLat(position(dot.at))
      if (dot && !placed) marker.addTo(map)
      if (!dot) marker.remove()
      placed = dot !== null
      void loaded.then(() => {
        const ring = dot ? circle(dot.at, dot.radius).map(position) : []
        map.getSource<GeoJSONSource>('accuracy')!.setData(feature({ type: 'Polygon', coordinates: dot ? [ring] : [] }))
      })
    },
    showHeading(degrees) {
      heading = degrees
      aimBeam()
    },
    showPath(paths) {
      const coordinates = paths.map((path) => projection.line(path).map(position))
      void loaded.then(() => map.getSource<GeoJSONSource>('path')!.setData(feature({ type: 'MultiLineString', coordinates })))
    },
    showNames(on) {
      named = on
      for (const layer of style.layers) if (layer.type === 'symbol' && !hidden.has(layer.id)) showLayer(layer.id, on)
    },
    onMove(listener) {
      // Only gestures carry an original event; moves made by the app do not.
      map.on('move', (event) => listener(Boolean(event.originalEvent)))
    },
    resize: () => void map.resize(),
  }
}
