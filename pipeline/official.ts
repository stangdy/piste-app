import { distance, pathLength } from '../core/geo.ts'
import type { Graph } from '../core/graph.ts'
import type { OfficialMap } from '../core/resort.ts'
import { createDrawnMap, type Pixel, type Trace } from '../core/drawn-map.ts'
import type { LatLon } from '../core/types.ts'

/** resorts/<id>/official-map.json: a drawing's runs and lifts, matched by hand to OpenStreetMap lines. */
export interface OfficialMatch extends Omit<OfficialMap, 'traces'> {
  paths: { line: number; from: [number, number]; to: [number, number]; drawn: [number, number][] }[]
}

/** Metres a junction may move on OpenStreetMap before the match needs checking by hand. */
const MOVED = 15
/** Spacing of matched points along a line, in metres. */
const SPACING = 20
/** The most that pinning a crossing may stretch or squeeze part of a line. */
const MAX_STRETCH = 3

/** Pairs points along each real line with points along the drawn one. */
export function matchOfficialMap({ paths, ...map }: OfficialMatch, graph: Graph): OfficialMap {
  const ends = createDrawnMap(
    paths.map(({ from, to, drawn }) => [[...from, ...drawn[0]!], [...to, ...drawn.at(-1)!]] as Trace),
  )
  const matched = paths.map(({ line, from, to, drawn }): Matched => {
    const near = (p: LatLon, [lat, lon]: [number, number]) => distance(p, { lat, lon }) < MOVED
    const edge = graph.edges.find((e) => e.line === line && near(e.path[0]!, from) && near(e.path.at(-1)!, to))
    if (!edge) throw new Error(`Official map: line ${line} from ${from} to ${to} is no longer on the map`)

    const steps = Math.max(1, Math.round(edge.length / SPACING))
    const ground = resample(edge.path, pathLength(edge.path), distance, steps, mixGround)
    const pixels = drawn.map(([x, y]) => ({ x, y }))
    const total = drawnLength(pixels)
    // Lifts run straight, so even spacing is right. Runs are matched bend to bend.
    const fine = steps * 4
    const along = resample(pixels, total, gap, fine, mixPixel)
    const picks =
      edge.kind === 'lift' ? ground.map((_, i) => i * 4) : align(ground.map((p) => ends.toDrawing(p)), along, total)
    return { ground, pixels, at: picks.map((pick) => (pick / fine) * total), total }
  })
  pinCrossings(matched)

  const traces = matched.map(({ ground, pixels, at, total }) =>
    ground.map((p, i): Trace[number] => {
      const { x, y } = pointAt(pixels, total, at[i]!)
      return [round(p.lat, 6), round(p.lon, 6), round(x, 1), round(y, 1)]
    }),
  )
  return { ...map, traces }
}

interface Matched {
  ground: LatLon[]
  pixels: Pixel[]
  /** For each ground point, how many pixels along the drawn line it belongs. */
  at: number[]
  total: number
}

/**
 * Where a lift passes over a run, both on the ground and on the drawing, that spot
 * is known exactly. Slides both lines to meet there, as artists space them unevenly.
 */
function pinCrossings(lines: Matched[]) {
  const pins: [was: number, now: number][][] = lines.map(() => [])
  lines.forEach((a, i) => {
    lines.slice(i + 1).forEach((b, offset) => {
      const real = crossings(a.ground.map(flat), b.ground.map(flat))
      const drawn = crossings(a.pixels, b.pixels)
      if (real.length === 0 || real.length !== drawn.length) return
      real.forEach(([alongA, alongB], n) => {
        pins[i]!.push([between(a.at, alongA), lengthTo(a.pixels, drawn[n]![0])])
        pins[i + 1 + offset]!.push([between(b.at, alongB), lengthTo(b.pixels, drawn[n]![1])])
      })
    })
  })
  lines.forEach((line, i) => {
    const kept: [number, number][] = [[0, 0], [line.total, line.total]]
    // Smallest corrections first; any that would bunch the line up badly are left out.
    for (const pin of pins[i]!.toSorted((a, b) => Math.abs(a[0] - a[1]) - Math.abs(b[0] - b[1]))) {
      const next = [...kept, pin].toSorted((a, b) => a[0] - b[0])
      const fair = next.slice(1).every(([was, now], k) => {
        const stretch = (now - next[k]![1]) / (was - next[k]![0])
        return stretch > 1 / MAX_STRETCH && stretch < MAX_STRETCH
      })
      if (fair) kept.splice(0, kept.length, ...next)
    }
    line.at = line.at.map((value) => {
      const k = Math.max(1, kept.findIndex(([was]) => was >= value - 1e-9))
      const [[was0, now0], [was1, now1]] = [kept[k - 1]!, kept[k]!]
      return now0 + ((value - was0) / (was1 - was0)) * (now1 - now0)
    })
  })
}

/** Places where two lines cross, as fractional point numbers along each, in order along the first. */
function crossings(a: Pixel[], b: Pixel[]): [number, number][] {
  const found: [number, number][] = []
  for (let i = 1; i < a.length; i++) {
    for (let j = 1; j < b.length; j++) {
      const [p, q, r, s] = [a[i - 1]!, a[i]!, b[j - 1]!, b[j]!]
      const [ax, ay, bx, by] = [q.x - p.x, q.y - p.y, s.x - r.x, s.y - r.y]
      const det = ax * by - ay * bx
      const t = ((r.x - p.x) * by - (r.y - p.y) * bx) / det
      const u = ((r.x - p.x) * ay - (r.y - p.y) * ax) / det
      if (t >= 0 && t < 1 && u >= 0 && u < 1) found.push([i - 1 + t, j - 1 + u])
    }
  }
  return found.filter(([t, u]) => t > 0.01 && u > 0.01 && t < a.length - 1.01 && u < b.length - 1.01)
}

const flat = (p: LatLon): Pixel => ({ x: p.lon * Math.cos((p.lat * Math.PI) / 180), y: p.lat })
const gap = (a: Pixel, b: Pixel) => Math.hypot(a.x - b.x, a.y - b.y)
const drawnLength = (path: Pixel[]) => path.slice(1).reduce((sum, p, i) => sum + gap(path[i]!, p), 0)
const between = (values: number[], i: number) =>
  values[Math.floor(i)]! + (values[Math.ceil(i)]! - values[Math.floor(i)]!) * (i % 1)
const lengthTo = (path: Pixel[], i: number) => {
  const whole = Math.floor(i)
  return drawnLength(path.slice(0, whole + 1)) + (i % 1) * gap(path[whole]!, path[whole + 1] ?? path[whole]!)
}
function pointAt(path: Pixel[], total: number, length: number): Pixel {
  let left = Math.min(length, total)
  for (let i = 1; i < path.length; i++) {
    const step = gap(path[i - 1]!, path[i]!)
    if (left <= step || i === path.length - 1) return mixPixel(path[i - 1]!, path[i]!, step ? Math.min(1, left / step) : 0)
    left -= step
  }
  return path.at(-1)!
}

/**
 * Chooses a drawn point for each real one, in order and without skipping far,
 * so that the two lines turn together.
 */
function align(expected: Pixel[], along: Pixel[], total: number): number[] {
  const last = along.length - 1
  const even = last / (expected.length - 1)
  const reach = Math.ceil(even * 3)
  const shift = (points: Pixel[], share: number) => {
    const [a, b] = [points[0]!, points.at(-1)!]
    return { x: a.x + (b.x - a.x) * share, y: a.y + (b.y - a.y) * share }
  }
  // Compare shapes, not positions: measure both from the straight line between the ends.
  const shape = (points: Pixel[], i: number) => {
    const base = shift(points, i / (points.length - 1))
    return { x: points[i]!.x - base.x, y: points[i]!.y - base.y }
  }
  const want = expected.map((_, i) => shape(expected, i))
  const have = along.map((p) => p)
  const origin = along[0]!
  const end = along[last]!
  const cost: number[][] = expected.map(() => Array(last + 1).fill(Infinity))
  const back: number[][] = expected.map(() => Array(last + 1).fill(0))
  cost[0]![0] = 0
  for (let i = 1; i < expected.length; i++) {
    const share = i / (expected.length - 1)
    const target = {
      x: origin.x + (end.x - origin.x) * share + want[i]!.x,
      y: origin.y + (end.y - origin.y) * share + want[i]!.y,
    }
    for (let j = 1; j <= last; j++) {
      let best = Infinity
      for (let k = Math.max(0, j - reach); k < j; k++) {
        // Uneven spacing costs a little, so straight stretches stay evenly spread.
        const stretch = ((j - k) / even - 1) * (total / expected.length)
        const value = cost[i - 1]![k]! + stretch * stretch
        if (value < best) {
          best = value
          back[i]![j] = k
        }
      }
      const miss = Math.hypot(have[j]!.x - target.x, have[j]!.y - target.y)
      cost[i]![j] = best + Math.min(miss, 60) ** 2 * 0.15
    }
  }
  const picks = [last]
  for (let i = expected.length - 1; i > 0; i--) picks.unshift(back[i]![picks[0]!]!)
  return picks
}

function resample<P extends object>(path: readonly P[], total: number, gap: (a: P, b: P) => number, steps: number, mix: (a: P, b: P, t: number) => P): P[] {
  const out = [path[0]!]
  let [i, walked] = [0, 0]
  for (let s = 1; s < steps; s++) {
    const target = (total * s) / steps
    while (i < path.length - 2 && walked + gap(path[i]!, path[i + 1]!) < target) walked += gap(path[i]!, path[++i]!)
    out.push(mix(path[i]!, path[i + 1]!, (target - walked) / (gap(path[i]!, path[i + 1]!) || 1)))
  }
  return [...out, path.at(-1)!]
}

const mixGround = <P extends LatLon>(a: P, b: P, t: number): P => ({ ...a, lat: a.lat + (b.lat - a.lat) * t, lon: a.lon + (b.lon - a.lon) * t })
const mixPixel = (a: Pixel, b: Pixel, t: number): Pixel => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t })
const round = (value: number, places: number) => Number(value.toFixed(places))
