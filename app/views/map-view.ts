import { Map, Marker, setWorkerUrl, type GeoJSONSource, type StyleSpecification } from 'maplibre-gl'
import 'maplibre-gl/dist/maplibre-gl.css'
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url'
import { circle } from '../../core/geo.ts'
import type { Box, ResortPack } from '../../core/resort.ts'
import type { Fix, LatLon } from '../../core/types.ts'
import { feature, position } from './layers.ts'

// Bundled with the app so that the map also works offline.
setWorkerUrl(workerUrl)

export interface Camera {
  centre: LatLon
  zoom: number
}

/** One way of looking at the resort. The piste map and the real map are both one of these. */
export interface MapView {
  readonly container: HTMLElement
  camera(): Camera
  look(camera: Camera, animate?: boolean): void
  showPosition(fix: Fix): void
  /** Names are left off in the small inset, where they would only be clutter. */
  showNames(on: boolean): void
  showLayer(id: string, on: boolean): void
  onMove(listener: (byUser: boolean) => void): void
  /** Call after the container changes size. */
  resize(): void
}

const MAX_ZOOM = 19
const MARGIN = 0.1

/** As far as the map can be moved: a little beyond the resort, so its edges can be centred. */
export function surroundings({ bbox: [south, west, north, east] }: ResortPack): Box {
  return [south - MARGIN, west - MARGIN, north + MARGIN, east + MARGIN]
}

export function createMapView(container: HTMLElement, pack: ResortPack, style: StyleSpecification): MapView {
  const [south, west, north, east] = surroundings(pack)
  const points = pack.graph.edges.flatMap((edge) => edge.path)
  const lats = points.map((p) => p.lat)
  const lons = points.map((p) => p.lon)

  const map = new Map({
    container,
    style,
    bounds: [Math.min(...lons), Math.min(...lats), Math.max(...lons), Math.max(...lats)],
    fitBoundsOptions: { padding: { top: 150, bottom: 150, left: 24, right: 24 } },
    maxBounds: [west, south, east, north],
    maxZoom: MAX_ZOOM,
    dragRotate: false,
    pitchWithRotate: false,
    // The app shows its own credits, clear of the controls.
    attributionControl: false,
  })
  map.touchZoomRotate.disableRotation()

  const dot = document.createElement('div')
  dot.className = 'position-dot'
  dot.setAttribute('role', 'img')
  dot.setAttribute('aria-label', 'Your position')
  const marker = new Marker({ element: dot })
  let placed = false

  const loaded = new Promise<void>((resolve) => {
    map.once('load', () => {
      container.dataset['ready'] = ''
      resolve()
    })
  })
  const showLayer = (id: string, on: boolean) =>
    void loaded.then(() => map.setLayoutProperty(id, 'visibility', on ? 'visible' : 'none'))

  return {
    container,
    showLayer,
    camera() {
      const { lat, lng } = map.getCenter()
      return { centre: { lat, lon: lng }, zoom: map.getZoom() }
    },
    look({ centre, zoom }, animate = false) {
      const target = { center: position(centre), zoom: Math.min(zoom, MAX_ZOOM) }
      if (animate) map.easeTo({ ...target, duration: 500 })
      else map.jumpTo(target)
    },
    showPosition(fix) {
      marker.setLngLat(position(fix))
      if (!placed) marker.addTo(map)
      placed = true
      void loaded.then(() => {
        const ring = circle(fix, fix.accuracy).map(position)
        map.getSource<GeoJSONSource>('accuracy')!.setData(feature({ type: 'Polygon', coordinates: [ring] }))
      })
    },
    showNames(on) {
      for (const layer of style.layers) if (layer.type === 'symbol') showLayer(layer.id, on)
    },
    onMove(listener) {
      // Only gestures carry an original event; moves made by the app do not.
      map.on('move', (event) => listener(Boolean(event.originalEvent)))
    },
    resize: () => void map.resize(),
  }
}
