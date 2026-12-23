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

/** The nearest view to this one whose ground lies inside the box: closer in if it must be, then moved. */
export function viewInside(view: View, box: Box, maxZoom: number): { centre: LatLon; zoom: number } {
  let zoom = view.zoom
  for (let i = 0; i < 200 && zoom < maxZoom && keepInside(groundCorners({ ...view, zoom }), box).tooWide; i++) zoom += 0.02
  const move = keepInside(groundCorners({ ...view, zoom }), box)
  return { centre: { lat: view.centre.lat + move.lat, lon: view.centre.lon + move.lon }, zoom }
}
