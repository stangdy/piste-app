import { destination, nearestOnPath, pathLength } from './geo.ts'
import { normalise } from './heading.ts'
import type { LatLon } from './types.ts'

/** A spot on a drawing, in image pixels from the top left. */
export interface Pixel {
  x: number
  y: number
}

/** One run or lift: where each point really is, and where the artist drew it. */
export type Trace = [lat: number, lon: number, x: number, y: number][]

export interface DrawnMap {
  /** Where to draw someone. On a run or lift, this is on its drawn line. */
  place(p: LatLon): Pixel & { metresFromLine: number }
  /** A smooth version of the above, for moving the view around. */
  toDrawing(p: LatLon): Pixel
  toGround(p: Pixel): LatLon
  /** The real place of the nearest spot on a drawn run or lift, or null if none is within this many pixels. */
  onLine(p: Pixel, within: number): LatLon | null
  /** Which way a compass direction points on the drawing around a spot, in degrees clockwise from up. */
  direction(p: LatLon, bearing: number): number
  /** Pixels drawn per metre, on average. */
  scale: number
  /** Where north points on the drawing overall, in degrees clockwise from up. Steady, unlike `direction`. */
  north: number
}

/** GPS is this uncertain at best, so closer lines count as no closer. Metres. */
const GPS_NOISE = 3
/** The smooth estimate counts like a line this far away, so it takes over off-piste. Metres. */
const ESTIMATE = 60
/** How strongly the nearest line wins. */
const PULL = 4
/** Keeps weights finite on top of a known point. Metres. */
const SOFTEN = 8

/** Directions are measured across this far each way. Any less picks up the drawing's small wiggles. Metres. */
const LOOK_AROUND = 100

const METRES_PER_DEGREE = 111_195

interface Pair {
  east: number
  north: number
  x: number
  y: number
}
/** x = a * east + b * north + c, and the same for y. */
interface Fit {
  x: number
  y: number
  a: number
  b: number
  d: number
  e: number
}

/**
 * Relates the real ground to an artist's drawing of it. Between known lines, each
 * spot uses a straight-line fit that favours whatever is known nearby.
 */
export function createDrawnMap(traces: readonly Trace[]): DrawnMap {
  const [lat0, lon0] = traces[0]![0]!
  const perLon = METRES_PER_DEGREE * Math.cos((lat0 * Math.PI) / 180)
  const toMetres = (p: LatLon) => ({ east: (p.lon - lon0) * perLon, north: (p.lat - lat0) * METRES_PER_DEGREE })
  const pairs: Pair[] = traces.flat().map(([lat, lon, x, y]) => ({ ...toMetres({ lat, lon }), x, y }))
  const lines = traces.map((trace) => ({ trace, path: trace.map(([lat, lon]) => ({ lat, lon })) }))

  const ground = lines.reduce((sum, { path }) => sum + pathLength(path), 0)
  const drawn = traces.reduce(
    (sum, trace) => sum + trace.slice(1).reduce((s, [, , x, y], i) => s + Math.hypot(x - trace[i]![2], y - trace[i]![3]), 0),
    0,
  )

  function fit(east: number, north: number): Fit {
    let [w, we, wn, wx, wy] = [0, 0, 0, 0, 0]
    const weights = pairs.map((p) => {
      const weight = 1 / ((p.east - east) ** 2 + (p.north - north) ** 2 + SOFTEN ** 2) ** 2
      w += weight
      we += weight * p.east
      wn += weight * p.north
      wx += weight * p.x
      wy += weight * p.y
      return weight
    })
    const [me, mn, mx, my] = [we / w, wn / w, wx / w, wy / w]
    let [ee, en, nn, ex, nx, ey, ny] = [0, 0, 0, 0, 0, 0, 0]
    pairs.forEach((p, i) => {
      const [weight, e, n, x, y] = [weights[i]!, p.east - me, p.north - mn, p.x - mx, p.y - my]
      ee += weight * e * e
      en += weight * e * n
      nn += weight * n * n
      ex += weight * e * x
      nx += weight * n * x
      ey += weight * e * y
      ny += weight * n * y
    })
    const det = ee * nn - en * en
    const a = (ex * nn - nx * en) / det
    const b = (nx * ee - ex * en) / det
    const d = (ey * nn - ny * en) / det
    const e = (ny * ee - ey * en) / det
    return { x: mx + a * (east - me) + b * (north - mn), y: my + d * (east - me) + e * (north - mn), a, b, d, e }
  }

  const smooth = (p: LatLon) => {
    const { east, north } = toMetres(p)
    return fit(east, north)
  }

  return {
    place(p) {
      // Every line pulls the dot towards its own drawn spot, the nearest by far the most.
      // This keeps it on a run or lift, yet lets it glide rather than jump between two.
      const estimate = smooth(p)
      let weight = 1 / ESTIMATE ** PULL
      let [x, y] = [estimate.x * weight, estimate.y * weight]
      let metresFromLine = Infinity
      for (const { trace, path } of lines) {
        const near = nearestOnPath(p, path)
        if (!near) continue
        metresFromLine = Math.min(metresFromLine, near.distance)
        const [, , ax, ay] = trace[near.segment]!
        const [, , bx, by] = trace[near.segment + 1]!
        const pull = 1 / (near.distance + GPS_NOISE) ** PULL
        x += (ax + (bx - ax) * near.t) * pull
        y += (ay + (by - ay) * near.t) * pull
        weight += pull
      }
      return { x: x / weight, y: y / weight, metresFromLine }
    },
    toDrawing(p) {
      const { x, y } = smooth(p)
      return { x, y }
    },
    toGround(pixel) {
      // Start at the nearest known point, then follow the local fit to the pixel.
      const off = (q: Pixel) => Math.hypot(q.x - pixel.x, q.y - pixel.y)
      const start = pairs.reduce((best, p) => (off(p) < off(best) ? p : best))
      let { east, north } = start
      let best = { east, north, miss: Infinity }
      for (let i = 0; i < 25; i++) {
        const f = fit(east, north)
        const miss = off(f)
        if (miss < best.miss) best = { east, north, miss }
        if (miss < 0.05) break
        const det = f.a * f.e - f.b * f.d
        const [dx, dy] = [pixel.x - f.x, pixel.y - f.y]
        const [de, dn] = [(f.e * dx - f.b * dy) / det, (f.a * dy - f.d * dx) / det]
        // Short steps: the fit only holds close by.
        const step = Math.min(i < 12 ? 1 : 0.5, 150 / (Math.hypot(de, dn) || 1))
        east += de * step
        north += dn * step
      }
      return { lat: lat0 + best.north / METRES_PER_DEGREE, lon: lon0 + best.east / perLon }
    },
    onLine(pixel, within) {
      let best: { at: LatLon; miss: number } | null = null
      for (const trace of traces) {
        for (let i = 1; i < trace.length; i++) {
          const [alat, alon, ax, ay] = trace[i - 1]!
          const [blat, blon, bx, by] = trace[i]!
          const [dx, dy] = [bx - ax, by - ay]
          const size = dx * dx + dy * dy
          const t = size === 0 ? 0 : Math.min(1, Math.max(0, ((pixel.x - ax) * dx + (pixel.y - ay) * dy) / size))
          const miss = Math.hypot(ax + dx * t - pixel.x, ay + dy * t - pixel.y)
          if (miss > within || (best && miss >= best.miss)) continue
          best = { at: { lat: alat + (blat - alat) * t, lon: alon + (blon - alon) * t }, miss }
        }
      }
      return best?.at ?? null
    },
    direction(p, bearing) {
      const back = smooth(destination(p, -LOOK_AROUND, bearing))
      const ahead = smooth(destination(p, LOOK_AROUND, bearing))
      return normalise((Math.atan2(ahead.x - back.x, back.y - ahead.y) * 180) / Math.PI)
    },
    scale: drawn / ground,
    north: overallNorth(pairs),
  }
}

/** The one turn that best lines the ground up with the drawing as a whole. */
function overallNorth(pairs: readonly Pair[]): number {
  const mean = (pick: (p: Pair) => number) => pairs.reduce((sum, p) => sum + pick(p), 0) / pairs.length
  const [me, mn, mx, my] = [mean((p) => p.east), mean((p) => p.north), mean((p) => p.x), mean((p) => p.y)]
  let [along, across] = [0, 0]
  for (const p of pairs) {
    const [east, north, right, up] = [p.east - me, p.north - mn, p.x - mx, my - p.y]
    along += east * right + north * up
    across += north * right - east * up
  }
  return normalise((Math.atan2(across, along) * 180) / Math.PI)
}
