import type { LatLon } from './types.ts'

const EARTH_RADIUS = 6_371_000
const RAD = Math.PI / 180

/** Metres between two points. */
export function distance(a: LatLon, b: LatLon): number {
  const h =
    Math.sin(((b.lat - a.lat) * RAD) / 2) ** 2 +
    Math.cos(a.lat * RAD) * Math.cos(b.lat * RAD) * Math.sin(((b.lon - a.lon) * RAD) / 2) ** 2
  return 2 * EARTH_RADIUS * Math.asin(Math.sqrt(h))
}

export function pathLength(path: readonly LatLon[]): number {
  let total = 0
  for (let i = 1; i < path.length; i++) total += distance(path[i - 1]!, path[i]!)
  return total
}

export interface PathPoint {
  point: LatLon
  /** Metres from the query point. */
  distance: number
  /** Index of the segment's first vertex, and how far along it (0 to 1). */
  segment: number
  t: number
}

/** Closest point on a path. Flat-earth maths, accurate to well under 1% at resort scale. */
export function nearestOnPath(p: LatLon, path: readonly LatLon[]): PathPoint | null {
  const kx = Math.cos(p.lat * RAD)
  let best: PathPoint | null = null
  for (let i = 0; i < path.length - 1; i++) {
    const a = path[i]!
    const b = path[i + 1]!
    const [ax, ay] = [(a.lon - p.lon) * kx, a.lat - p.lat]
    const [dx, dy] = [(b.lon - a.lon) * kx, b.lat - a.lat]
    const size = dx * dx + dy * dy
    const t = size === 0 ? 0 : Math.min(1, Math.max(0, -(ax * dx + ay * dy) / size))
    const point = { lat: a.lat + (b.lat - a.lat) * t, lon: a.lon + (b.lon - a.lon) * t }
    const d = distance(p, point)
    if (!best || d < best.distance) best = { point, distance: d, segment: i, t }
  }
  return best
}

export function insidePolygon(p: LatLon, ring: readonly LatLon[]): boolean {
  let inside = false
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[i]!
    const b = ring[j]!
    if (a.lat > p.lat !== b.lat > p.lat) {
      if (p.lon < ((b.lon - a.lon) * (p.lat - a.lat)) / (b.lat - a.lat) + a.lon) inside = !inside
    }
  }
  return inside
}

/** The point a given distance away, with bearings in degrees clockwise from north. */
export function destination(from: LatLon, metres: number, bearing: number): LatLon {
  const north = metres * Math.cos(bearing * RAD)
  const east = metres * Math.sin(bearing * RAD)
  return {
    lat: from.lat + north / EARTH_RADIUS / RAD,
    lon: from.lon + east / (EARTH_RADIUS * Math.cos(from.lat * RAD)) / RAD,
  }
}

/** A closed ring of points around a centre. */
export function circle(centre: LatLon, radius: number, steps = 64): LatLon[] {
  return Array.from({ length: steps + 1 }, (_, i) => destination(centre, radius, ((i % steps) * 360) / steps))
}

/** Box is south, west, north, east. */
export function insideBox(p: LatLon, [south, west, north, east]: readonly [number, number, number, number]): boolean {
  return p.lat >= south && p.lat <= north && p.lon >= west && p.lon <= east
}

/** Direction from one point to another, in degrees clockwise from north. */
export function bearing(from: LatLon, to: LatLon): number {
  const east = (to.lon - from.lon) * Math.cos(((from.lat + to.lat) / 2) * RAD)
  return (Math.atan2(east, to.lat - from.lat) / RAD + 360) % 360
}

/** The stretch of a path between two distances along it, in metres. */
export function stretch(path: readonly LatLon[], from: number, to: number): LatLon[] {
  const out: LatLon[] = []
  let walked = 0
  for (let i = 1; i < path.length; i++) {
    const [a, b] = [path[i - 1]!, path[i]!]
    const size = distance(a, b)
    const at = (metres: number) => {
      const t = size === 0 ? 0 : (metres - walked) / size
      return { lat: a.lat + (b.lat - a.lat) * t, lon: a.lon + (b.lon - a.lon) * t }
    }
    if (walked + size >= from && walked <= to) {
      if (out.length === 0) out.push(at(Math.max(from, walked)))
      out.push(at(Math.min(to, walked + size)))
    }
    walked += size
  }
  return out
}

/** The same path with extra points, so that none are further apart than this. Metres. */
export function spaced(path: readonly LatLon[], apart: number): LatLon[] {
  return path.flatMap((b, i) => {
    if (i === 0) return [b]
    const a = path[i - 1]!
    const steps = Math.max(1, Math.ceil(distance(a, b) / apart))
    return Array.from({ length: steps }, (_, n) => {
      const t = (n + 1) / steps
      return { lat: a.lat + (b.lat - a.lat) * t, lon: a.lon + (b.lon - a.lon) * t }
    })
  })
}
