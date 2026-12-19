import { distance, nearestOnPath, pathLength } from './geo.ts'
import type { LatLon } from './types.ts'

export interface Point extends LatLon {
  ele: number
}

/** European colours: green, blue, red, black. */
export type Difficulty = 'novice' | 'easy' | 'intermediate' | 'advanced'

/** A lift or run as mapped, before it is cut at junctions. */
export interface Line {
  id: number
  kind: 'lift' | 'run'
  name: string | null
  difficulty: Difficulty | null
  /** Level connections can be travelled both ways. */
  bothWays: boolean
  /** Ride time for lifts where known, in seconds. */
  duration: number | null
  points: Point[]
  /** Map node ids, one per point. Lines that share an id meet there. */
  nodeIds: number[]
}

export interface Edge {
  /** The line this came from, or null for a gap closed by the builder. */
  line: number | null
  kind: 'lift' | 'run' | 'link'
  name: string | null
  difficulty: Difficulty | null
  from: number
  to: number
  path: Point[]
  /** Metres along the ground. */
  length: number
  /** Metres climbed: negative for descents. */
  rise: number
  /** Estimated seconds. */
  time: number
}

export interface Graph {
  nodes: Point[]
  edges: Edge[]
}

export interface BuildResult {
  graph: Graph
  warnings: string[]
}

// Rough average speeds including short stops, in metres per second.
// Estimates to be tuned against recorded tracks.
const RUN_SPEED: Record<Difficulty, number> = { novice: 3, easy: 6, intermediate: 7, advanced: 5 }
const UNGRADED_SPEED = 3
const LINK_SPEED = 1
const LIFT_SPEED = 2.5

/** A run drawn the wrong way round climbs by more than this many metres. */
const WRONG_WAY_RISE = 10

interface Cut {
  /** Position along the line: vertex index plus fraction. */
  at: number
  node: number
}

/**
 * Turns mapped lines into a directed graph: lifts go up, runs go down.
 * Lines meet where they share a map node. Any end that meets nothing is
 * joined to the nearest line if that is within `joinDistance` metres.
 */
export function buildGraph(input: readonly Line[], joinDistance: number): BuildResult {
  const warnings: string[] = []
  const lines = input.map((line) => orient(line, warnings))

  const nodes: Point[] = []
  const byMapId = new Map<number, number>()
  const addNode = (point: Point) => nodes.push(point) - 1
  const nodeFor = (mapId: number, point: Point) => {
    let node = byMapId.get(mapId)
    if (node === undefined) byMapId.set(mapId, (node = addNode(point)))
    return node
  }

  // People join and leave runs anywhere, but lifts only at their ends.
  const meets = new Map<number, Set<number>>()
  lines.forEach((line, index) => {
    for (const i of line.kind === 'lift' ? ends(line) : line.points.keys()) {
      const id = line.nodeIds[i]!
      meets.set(id, (meets.get(id) ?? new Set()).add(index))
    }
  })

  const cuts: Cut[][] = lines.map((line) =>
    line.points.flatMap((point, i) => {
      const isEnd = i === 0 || i === line.points.length - 1
      if (line.kind === 'lift' && !isEnd) return []
      const shared = meets.get(line.nodeIds[i]!)!.size > 1
      return isEnd || shared ? [{ at: i, node: nodeFor(line.nodeIds[i]!, point) }] : []
    }),
  )

  const links: Edge[] = []
  lines.forEach((line, index) => {
    for (const i of ends(line)) {
      if (meets.get(line.nodeIds[i]!)!.size > 1) continue
      const point = line.points[i]!
      const target = nearestLine(point, index, lines)
      const label = `${line.name ?? `unnamed ${line.kind}`} (${line.id}) ${i === 0 ? 'start' : 'end'}`
      if (!target || target.distance > joinDistance) {
        warnings.push(`${label} meets nothing${target ? `; nearest is ${Math.round(target.distance)} m away` : ''}`)
        continue
      }
      const other = cuts[target.line]!
      let node = other.find((cut) => Math.abs(cut.at - target.at) < 1e-6)?.node
      if (node === undefined) {
        node = addNode(pointAt(lines[target.line]!.points, target.at))
        other.push({ at: target.at, node })
      }
      const own = nodeFor(line.nodeIds[i]!, point)
      if (own === node || links.some((link) => link.from === own && link.to === node)) continue
      const path = [point, nodes[node]!]
      links.push(makeEdge(null, 'link', own, node, path), makeEdge(null, 'link', node, own, path.toReversed()))
    }
  })

  const edges = lines.flatMap((line, index) => {
    const sorted = cuts[index]!.toSorted((a, b) => a.at - b.at)
    return sorted.slice(1).flatMap((to, i) => {
      const from = sorted[i]!
      const path = slice(line.points, from.at, to.at)
      const edge = makeEdge(line, line.kind, from.node, to.node, path)
      return line.bothWays ? [edge, makeEdge(line, line.kind, to.node, from.node, path.toReversed())] : [edge]
    })
  })

  return { graph: { nodes, edges: [...edges, ...links] }, warnings }
}

/** Every node that can be reached from `start` along allowed edges. */
export function reachable(graph: Graph, start: number, allow: (edge: Edge) => boolean = () => true): Set<number> {
  const out = new Map<number, number[]>()
  for (const edge of graph.edges) {
    if (allow(edge)) out.set(edge.from, [...(out.get(edge.from) ?? []), edge.to])
  }
  const seen = new Set([start])
  for (const node of seen) for (const next of out.get(node) ?? []) seen.add(next)
  return seen
}

const ends = (line: Line) => [0, line.points.length - 1]
const riseOf = (path: readonly Point[]) => path.at(-1)!.ele - path[0]!.ele

function orient(line: Line, warnings: string[]): Line {
  const rise = riseOf(line.points)
  const wrongWay = line.kind === 'lift' ? rise < 0 : !line.bothWays && rise > WRONG_WAY_RISE
  if (!wrongWay) return line
  if (line.kind === 'run') {
    warnings.push(`${line.name ?? 'unnamed run'} (${line.id}) was drawn uphill by ${Math.round(rise)} m; reversed`)
  }
  return { ...line, points: line.points.toReversed(), nodeIds: line.nodeIds.toReversed() }
}

function nearestLine(point: LatLon, self: number, lines: readonly Line[]) {
  let best: { line: number; at: number; distance: number } | null = null
  const offer = (line: number, at: number, d: number) => {
    if (!best || d < best.distance) best = { line, at, distance: d }
  }
  lines.forEach((line, index) => {
    if (index === self) return
    if (line.kind === 'lift') {
      for (const i of ends(line)) offer(index, i, distance(point, line.points[i]!))
    } else {
      const near = nearestOnPath(point, line.points)
      if (near) offer(index, near.segment + near.t, near.distance)
    }
  })
  return best as { line: number; at: number; distance: number } | null
}

function pointAt(points: readonly Point[], at: number): Point {
  const i = Math.min(Math.floor(at), points.length - 1)
  const t = at - i
  const a = points[i]!
  if (t === 0) return a
  const b = points[i + 1]!
  return {
    lat: a.lat + (b.lat - a.lat) * t,
    lon: a.lon + (b.lon - a.lon) * t,
    ele: a.ele + (b.ele - a.ele) * t,
  }
}

function slice(points: readonly Point[], from: number, to: number): Point[] {
  const middle = points.slice(Math.floor(from) + 1, Math.ceil(to))
  return [pointAt(points, from), ...middle, pointAt(points, to)]
}

function makeEdge(line: Line | null, kind: Edge['kind'], from: number, to: number, path: Point[]): Edge {
  const length = pathLength(path)
  const difficulty = line?.difficulty ?? null
  const speed =
    kind === 'link' ? LINK_SPEED : kind === 'lift' ? LIFT_SPEED : difficulty ? RUN_SPEED[difficulty] : UNGRADED_SPEED
  return {
    line: line?.id ?? null,
    kind,
    name: line?.name ?? null,
    difficulty,
    from,
    to,
    path,
    length,
    rise: riseOf(path),
    time: line?.duration ?? length / speed,
  }
}
