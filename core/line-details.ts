import { bearing, distance, nearestOnPath, pathLength } from './geo.ts'
import type { Edge, Graph, Point } from './graph.ts'
import { wholeLine, type Spot } from './locate.ts'
import { findRoute, mainLifts, nextLift } from './route.ts'
import type { LatLon } from './types.ts'

/** Steepness is measured over this much of a run, as heights are too rough to say more. Metres. */
const STRETCH = 100
const STEP = 10
/** Runs starting this close to the top of a lift count as leaving from it. Metres. */
const FROM_THE_TOP = 150
/** Side branches shorter than this aren't worth a mention. Metres. */
const BRANCH = 100

/** How high a run's chart is, for its width: heights and distances at one scale fill it on a run averaging 42%. */
export const CHART_SHAPE = 0.42

/**
 * The height at the top of the chart, so that a slope is drawn as steep as it is. Only what averages more than the
 * chart has room for is squeezed to fit.
 */
export const chartCeiling = (low: number, high: number, length: number): number => Math.max(high, low + length * CHART_SHAPE)

export interface Sample {
  /** Metres from the start. */
  along: number
  ele: number
  at: LatLon
}

export interface LineDetails {
  edge: Edge
  /** Every piece of it, branches included. */
  parts: Edge[]
  /** Its longest way from start to end, as indexes into the graph's edges. */
  chain: number[]
  length: number
  /** Metres gained from start to end: negative for runs. */
  rise: number
  seconds: number
  samples: Sample[]
  steepest: { from: number; to: number; /** 0.4 is 40%. */ slope: number }
  /** Which way it goes down, in degrees from north. */
  facing: number
  /** It has other ways down, not counted in the figures. */
  branches: boolean
  start: Spot
}

/** The run or lift nearest to a place, if one is within `reach` metres. */
export function lineAt(graph: Graph, at: LatLon, reach: number): Edge | null {
  let best: { edge: Edge; away: number } | null = null
  for (const edge of graph.edges) {
    if (edge.kind === 'link') continue
    const away = nearestOnPath(at, edge.path)!.distance
    if (away <= reach && away < (best?.away ?? Infinity)) best = { edge, away }
  }
  return best?.edge ?? null
}

/** The longest way through these pieces without visiting anywhere twice. */
function longest(parts: Edge[]): Edge[] {
  const total = (edges: Edge[]) => edges.reduce((sum, edge) => sum + edge.length, 0)
  const onwards = (node: number, seen: ReadonlySet<number>): Edge[] => {
    let best: Edge[] = []
    for (const edge of parts) {
      if (edge.from !== node || seen.has(edge.to)) continue
      const way = [edge, ...onwards(edge.to, new Set([...seen, edge.to]))]
      if (total(way) > total(best)) best = way
    }
    return best
  }
  return [...new Set(parts.map((edge) => edge.from))]
    .map((node) => onwards(node, new Set([node])))
    .reduce((a, b) => (total(b) > total(a) ? b : a), [])
}

function sample(path: Point[]): Sample[] {
  const samples: Sample[] = []
  let before = 0
  let next = 0
  path.slice(1).forEach((to, i) => {
    const from = path[i]!
    const length = distance(from, to)
    for (; length > 0 && next <= before + length; next += STEP) {
      const share = (next - before) / length
      const mix = (a: number, b: number) => a + (b - a) * share
      samples.push({ along: next, ele: mix(from.ele, to.ele), at: { lat: mix(from.lat, to.lat), lon: mix(from.lon, to.lon) } })
    }
    before += length
  })
  const { lat, lon, ele } = path.at(-1)!
  if ((samples.at(-1)?.along ?? -1) < before) samples.push({ along: before, ele, at: { lat, lon } })
  return samples
}

/** How steep it is around a sample, over STRETCH metres where there are that many. */
export function slopeAt(samples: readonly Sample[], index: number): { from: number; to: number; slope: number } {
  const half = STRETCH / STEP / 2
  const first = Math.max(0, Math.min(index - half, samples.length - 1 - 2 * half))
  const [a, b] = [samples[first]!, samples[Math.min(samples.length - 1, first + 2 * half)]!]
  return { from: a.along, to: b.along, slope: b.along > a.along ? Math.abs(b.ele - a.ele) / (b.along - a.along) : 0 }
}

export function lineDetails(graph: Graph, edge: Edge): LineDetails {
  const parts = wholeLine(graph, edge)
  const way = longest(parts)
  const path = way.flatMap((part, i) => (i ? part.path.slice(1) : part.path))
  const samples = sample(path)
  const [first, last] = [path[0]!, path.at(-1)!]
  const length = pathLength(path)
  const chain = way.map((part) => graph.edges.indexOf(part))
  // Level connections are listed once for each way.
  const pairs = new Set(parts.map((part) => [part.from, part.to].sort().join()))
  const everything = parts.reduce((sum, part) => sum + part.length, 0) / (pairs.size < parts.length ? 2 : 1)
  return {
    edge,
    parts,
    chain,
    length,
    rise: last.ele - first.ele,
    seconds: way.reduce((sum, part) => sum + part.time, 0),
    samples,
    steepest: samples.map((_, i) => slopeAt(samples, i)).reduce((a, b) => (b.slope > a.slope ? b : a)),
    facing: last.ele > first.ele ? bearing(last, first) : bearing(first, last),
    branches: everything - length > BRANCH,
    start: { edge: chain[0]!, along: 0, away: 0 },
  }
}

/** How far along its longest way someone is, or null if they are elsewhere. */
export function progress(graph: Graph, { chain }: LineDetails, spot: Spot | null): number | null {
  const index = spot ? chain.indexOf(spot.edge) : -1
  if (index < 0) return null
  return chain.slice(0, index).reduce((sum, each) => sum + graph.edges[each]!.length, 0) + spot!.along
}

/** The lift whose top is the shortest way above a run, without riding another. */
export function liftTo(graph: Graph, { start }: LineDetails): { lift: Edge; metres: number } | null {
  let best: { lift: Edge; metres: number } | null = null
  for (const lift of mainLifts(graph)) {
    const route = findRoute(graph, { edge: graph.edges.indexOf(lift), along: lift.length, away: 0 }, [start], (edge) => edge.kind !== 'lift')
    if (route && route.metres < (best?.metres ?? Infinity)) best = { lift, metres: route.metres }
  }
  return best
}

/** The first main lift after the end of a run. */
export function liftAfter(graph: Graph, { chain }: LineDetails): { lift: Edge; metres: number } | null {
  const edge = chain.at(-1)!
  return nextLift(graph, { edge, along: graph.edges[edge]!.length, away: 0 })
}

/** The named runs that leave from the top of a lift. */
export function runsFrom(graph: Graph, lift: Edge): Edge[] {
  const reached = new Map([[lift.to, 0]])
  const found = new Map<string, Edge>()
  for (const [node, far] of reached) {
    for (const edge of graph.edges) {
      if (edge.from !== node || edge.kind === 'lift') continue
      if (edge.name && edge.difficulty && !found.has(edge.name)) found.set(edge.name, edge)
      if (far + edge.length < FROM_THE_TOP && !reached.has(edge.to)) reached.set(edge.to, far + edge.length)
    }
  }
  return [...found.values()]
}
