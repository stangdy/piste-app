import { createDrawnMap, type Pixel } from '../../core/drawn-map.ts'
import { spaced } from '../../core/geo.ts'
import type { OfficialMap, ResortPack } from '../../core/resort.ts'
import type { LatLon } from '../../core/types.ts'
import { ACCURACY_LAYER, byZoom, directions, routeLayers, stepBack, type Width } from './layers.ts'
import { createMapView, type MapView } from './map-view.ts'

/** Further than this from any run or lift, the drawing can't show where someone is. Metres. */
const OFF_THE_MAP = 500

/** The artist bends straight lines, so paths are redrawn through points this close together. Metres. */
const SPACING = 25

const EARTH = 40_075_017
/** At this zoom, one pixel of the image is one pixel on screen. */
const FULL_SIZE = 14
const WORLD = 512 * 2 ** FULL_SIZE

/** How wide the route is over the drawing. */
const PICKED: Width = [byZoom, 3.5, 11]

/**
 * The resort's own drawing. It isn't to scale, so it is pinned to an empty part
 * of the world at 0, 0 and every position is translated on the way in and out.
 */
export function createOfficialMap(container: HTMLElement, pack: ResortPack, official: OfficialMap, imageUrl: string): MapView {
  const drawing = createDrawnMap(official.traces)
  const { width, height } = official

  const onSheet = ({ x, y }: Pixel): LatLon => ({
    lon: ((x - width / 2) / WORLD) * 360,
    lat: (Math.atan(Math.sinh((-(y - height / 2) / WORLD) * 2 * Math.PI)) * 180) / Math.PI,
  })
  const fromSheet = ({ lat, lon }: LatLon): Pixel => ({
    x: (lon / 360) * WORLD + width / 2,
    y: height / 2 - (Math.asinh(Math.tan((lat * Math.PI) / 180)) / (2 * Math.PI)) * WORLD,
  })
  const corner = (x: number, y: number): [number, number] => {
    const { lat, lon } = onSheet({ x, y })
    return [lon, lat]
  }

  const [south, west, north, east] = pack.terrain
  const within = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value))
  // How much closer a real map must zoom to show things at the same size as the drawing does.
  const metresAcross = EARTH * Math.cos((((south + north) / 2) * Math.PI) / 180)
  const zoomGap = Math.log2((drawing.scale * metresAcross) / WORLD)

  // Placing a point is slow, and a route is drawn again at every step along it.
  const drawnBefore = new Map<string, LatLon>()
  const drawnAt = (point: LatLon): LatLon => {
    const key = `${point.lat},${point.lon}`
    let at = drawnBefore.get(key)
    if (!at) {
      if (drawnBefore.size > 5000) drawnBefore.clear()
      drawnBefore.set(key, (at = onSheet(drawing.place(point))))
    }
    return at
  }

  let skier: LatLon | null = null

  return createMapView(container, {
    upright: 0,
    bounds: [...corner(0, height), ...corner(width, 0)],
    // Room to bring the edges to the middle of the screen.
    maxBounds: [...corner(-width / 2, height * 2.2), ...corner(width * 1.5, -height / 2)],
    maxZoom: FULL_SIZE + 2.5,
    padding: { top: 0, bottom: 0, left: 0, right: 0 },
    style: {
      version: 8,
      sources: {
        drawing: {
          type: 'image',
          url: imageUrl,
          coordinates: [corner(0, 0), corner(width, 0), corner(width, height), corner(0, height)],
        },
        path: { type: 'geojson', data: { type: 'FeatureCollection', features: [] } },
        route: { type: 'geojson', data: { type: 'FeatureCollection', features: [] } },
        'route-glow': { type: 'geojson', data: { type: 'FeatureCollection', features: [] }, lineMetrics: true },
        accuracy: { type: 'geojson', data: { type: 'FeatureCollection', features: [] } },
      },
      layers: stepBack([
        { id: 'background', type: 'background', paint: { 'background-color': '#dbe6ee' } },
        { id: 'drawing', type: 'raster', source: 'drawing', paint: { 'raster-fade-duration': 0 } },
        {
          id: 'path-edge', type: 'line', source: 'path', layout: { 'line-cap': 'round', 'line-join': 'round' },
          paint: { 'line-color': '#0a1628', 'line-width': byZoom(5, 10), 'line-gap-width': byZoom(4, 16.5) },
        },
        {
          // Runs along both sides, as yellow over the artwork would turn a blue run green.
          id: 'path', type: 'line', source: 'path', layout: { 'line-cap': 'round', 'line-join': 'round' },
          paint: { 'line-color': '#2b9bff', 'line-width': byZoom(3, 7), 'line-gap-width': byZoom(5, 18) },
        },
        ...routeLayers(PICKED),
        directions(PICKED, 90, true),
        ACCURACY_LAYER,
      ]),
    },
    projection: {
      toView({ centre, zoom }) {
        // Centre on the dot itself, which sits exactly on its run or lift.
        const onSkier = skier && centre.lat === skier.lat && centre.lon === skier.lon
        return { centre: onSheet(onSkier ? drawing.place(centre) : drawing.toDrawing(centre)), zoom: zoom - zoomGap }
      },
      fromView({ centre, zoom }) {
        const { lat, lon } = drawing.toGround(fromSheet(centre))
        return { centre: { lat: within(lat, south, north), lon: within(lon, west, east) }, zoom: zoom + zoomGap }
      },
      dot(fix) {
        skier = { lat: fix.lat, lon: fix.lon }
        const spot = drawing.place(fix)
        if (spot.metresFromLine > OFF_THE_MAP) return null
        return { at: onSheet(spot), radius: (fix.accuracy * drawing.scale * EARTH) / WORLD }
      },
      north: drawing.north,
      direction: (from, degrees) => drawing.direction(from, degrees),
      pin: (at) => onSheet(drawing.place(at)),
      // A tap on a drawn run means that run, even where the drawing is badly out of scale.
      pointed: (at, reach) => drawing.onLine(fromSheet(at), reach * drawing.scale) ?? drawing.toGround(fromSheet(at)),
      line: (path) => spaced(path, SPACING).map(drawnAt),
    },
  })
}
