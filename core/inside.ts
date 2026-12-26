import type { Box } from './resort.ts'
import type { LatLon } from './types.ts'

/**
 * How to bring points on the ground back inside a box: how far to move them, in degrees, and whether
 * they are spread wider or taller than the box itself, so that moving can't do it and the view must close in.
 * Nothing to do gives a move of zero.
 */
export function keepInside(points: readonly LatLon[], [south, west, north, east]: Box): { lat: number; lon: number; tooWide: boolean } {
  let [down, up, left, right] = [0, 0, 0, 0]
  for (const { lat, lon } of points) {
    down = Math.max(down, lat - north)
    up = Math.max(up, south - lat)
    left = Math.max(left, lon - east)
    right = Math.max(right, west - lon)
  }
  const lats = points.map((point) => point.lat)
  const lons = points.map((point) => point.lon)
  const tooWide = Math.max(...lats) - Math.min(...lats) > north - south || Math.max(...lons) - Math.min(...lons) > east - west
  return { lat: up - down, lon: right - left, tooWide }
}

/** Metres for one degree of latitude. */
const METRES_PER_DEGREE = 111_320
/** The map library's tiles are this many pixels across. */
const TILE = 512
const EARTH = 40_075_016.686

export interface View {
  centre: LatLon
  zoom: number
  /** Which compass direction is up the screen, in degrees. */
  bearing: number
  /** The screen, in pixels. */
  width: number
  height: number
}

/**
 * The ground a view takes in, as if it looked straight down. Leaning back, the far ground runs off towards
 * the horizon, where the haze hides the edge; holding that inside too would leave hardly anywhere to go.
 */
export function groundCorners({ centre, zoom, bearing, width, height }: View): LatLon[] {
  const across = Math.cos((centre.lat * Math.PI) / 180)
  const perPixel = (EARTH * across) / (TILE * 2 ** zoom)
  const [side, back] = [(width / 2) * perPixel, (height / 2) * perPixel]
  const turn = (bearing * Math.PI) / 180
  return [[-side, -back], [side, -back], [-side, back], [side, back]].map(([right, ahead]) => {
    const north = ahead! * Math.cos(turn) - right! * Math.sin(turn)
    const east = ahead! * Math.sin(turn) + right! * Math.cos(turn)
    return { lat: centre.lat + north / METRES_PER_DEGREE, lon: centre.lon + east / (METRES_PER_DEGREE * across) }
  })
}

/** The nearest view to this one whose ground lies inside the box: closer in if it must be, by just enough, then moved. */
export function viewInside(view: View, box: Box, maxZoom: number): { centre: LatLon; zoom: number } {
  const corners = groundCorners(view)
  const spread = (values: number[]) => Math.max(...values) - Math.min(...values)
  const tooWide = Math.max(spread(corners.map((at) => at.lat)) / (box[2] - box[0]), spread(corners.map((at) => at.lon)) / (box[3] - box[1]))
  // Each zoom level halves the ground in view. Exact, or pinching at the limit would shake between one step and the next.
  const zoom = tooWide > 1 ? Math.max(view.zoom, Math.min(maxZoom, view.zoom + Math.log2(tooWide))) : view.zoom
  const move = keepInside(groundCorners({ ...view, zoom }), box)
  return { centre: { lat: view.centre.lat + move.lat, lon: view.centre.lon + move.lon }, zoom }
}

/** The box, stretched to take in a view that already looks past its edge: it may stay, or come back, but go no further. */
export function boxWith(box: Box, view: View): Box {
  const corners = groundCorners(view)
  const [lats, lons] = [corners.map((at) => at.lat), corners.map((at) => at.lon)]
  return [Math.min(box[0], ...lats), Math.min(box[1], ...lons), Math.max(box[2], ...lats), Math.max(box[3], ...lons)]
}

/** The map library's camera is this many screen heights from what it looks at. */
const CAMERA_AWAY = 1.5
/** Metres from the map library's camera to what it looks at, on a screen this many pixels tall. */
export const cameraAway = (lat: number, zoom: number, height: number): number =>
  (CAMERA_AWAY * height * EARTH * Math.cos((lat * Math.PI) / 180)) / (TILE * 2 ** zoom)
/** How much of the way along the line of sight two views may differ by and still be one: their sums are rounded differently. */
const ROUNDING = 0.02

/**
 * Whether two views are from one camera, told apart only by how high the ground in the middle is taken to be. Letting
 * go of a map with mountains changes that: the middle slides along the line of sight, and the zoom to match, though
 * nothing moves on screen. `lean` is how far back the camera leans, in degrees, and `height` the whole screen's.
 */
export function sameCamera(before: View, after: Pick<View, 'centre' | 'zoom'>, lean: number, height: number): boolean {
  const across = Math.cos((before.centre.lat * Math.PI) / 180)
  const away = ({ centre, zoom }: Pick<View, 'centre' | 'zoom'>) => cameraAway(centre.lat, zoom, height)
  const north = (after.centre.lat - before.centre.lat) * METRES_PER_DEGREE
  const east = (after.centre.lon - before.centre.lon) * METRES_PER_DEGREE * across
  const turn = (before.bearing * Math.PI) / 180
  const [ahead, aside] = [north * Math.cos(turn) + east * Math.sin(turn), east * Math.cos(turn) - north * Math.sin(turn)]
  const sight = ahead / Math.sin((Math.max(1, lean) * Math.PI) / 180)
  const slack = 0.01 + ROUNDING * Math.abs(sight)
  return Math.abs(aside) <= slack && Math.abs(away(after) - away(before) - sight) <= slack
}
