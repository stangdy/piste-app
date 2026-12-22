import { bearing, nearestOnPath, pathLength } from './geo.ts'
import type { Edge, Graph } from './graph.ts'
import { turnBetween } from './heading.ts'
import { heightAlong } from './height.ts'
import type { Fix, LatLon } from './types.ts'

/** A place on the network of runs and lifts. */
export interface Spot {
  /** Index into the graph's edges. */
  edge: number
  /** Metres along that edge. */
  along: number
  /** Metres from the position to the line. */
  away: number
}

/** Runs are wide and drawn down the middle, so someone can be this far from the line and still on it. Metres. */
const WIDTH = 25
/** A poor GPS reading widens the search, but only this far, or it would match anything. Metres. */
const MOST_DOUBT = 40
/** Slower than this, the direction of travel means nothing. Metres per second. */
const MOVING = 1.5
/** Handicaps, in metres of extra distance. */
const WRONG_WAY = 45
const STANDING_AT_A_LIFT = 12
const CHANGE_OF_LINE = 10
/** Heights this close to the map's count as the same: chairs hang above the ground, and maps aren't exact. Metres. */
const HEIGHT_SLACK = 15
/** Beyond the slack, each metre of height that doesn't fit counts as this many metres of distance, up to the most. */
const PER_METRE_HIGH = 1.5
const MOST_FOR_HEIGHT = 60

const sameLine = (a: Edge, b: Edge) => a.kind === b.kind && (a.name !== null ? a.name === b.name : a.line === b.line)

/**
 * The run or lift someone is on, or null if they are near none. Where lines run
 * close together, it prefers the one that fits their direction and, if known, their height
 * above the sea, then the one they were on.
 */
export function locate(graph: Graph, fix: Fix, previous: Spot | null = null, height: number | null = null): Spot | null {
  const reach = WIDTH + Math.min(fix.accuracy, MOST_DOUBT)
  const course = (fix.speed ?? 0) >= MOVING ? fix.course : null
  const before = previous && graph.edges[previous.edge]!
  let best: (Spot & { score: number }) | null = null
  graph.edges.forEach((edge, index) => {
    if (edge.kind === 'link') return
    const near = nearestOnPath(fix, edge.path)
    if (!near || near.distance > reach) return
    let score = near.distance
    if (course !== null) {
      const off = Math.abs(turnBetween(bearing(edge.path[near.segment]!, edge.path[near.segment + 1]!), course))
      score += (WRONG_WAY * Math.max(0, off - 30)) / 150
    } else if (edge.kind === 'lift') score += STANDING_AT_A_LIFT
    if (before && !sameLine(before, edge)) score += CHANGE_OF_LINE
    if (height !== null) {
      const off = Math.abs(height - heightAlong(edge.path, near.segment, near.t))
      score += Math.min(MOST_FOR_HEIGHT, Math.max(0, off - HEIGHT_SLACK) * PER_METRE_HIGH)
    }
    if (best && score >= best.score) return
    const along = pathLength([...edge.path.slice(0, near.segment + 1), near.point])
    best = { edge: index, along: Math.min(along, edge.length), away: near.distance, score }
  })
  if (!best) return null
  const { edge, along, away } = best as Spot
  return { edge, along, away }
}

/** The closest point on any run to a place, with any others almost as close. Empty if none is within `limit` metres. */
export function nearestRuns(graph: Graph, place: LatLon, limit: number): Spot[] {
  const spots = graph.edges.flatMap((edge, index): Spot[] => {
    const near = edge.kind === 'run' ? nearestOnPath(place, edge.path) : null
    if (!near || near.distance > limit) return []
    const along = pathLength([...edge.path.slice(0, near.segment + 1), near.point])
    return [{ edge: index, along: Math.min(along, edge.length), away: near.distance }]
  })
  const closest = Math.min(...spots.map((spot) => spot.away))
  return spots.filter((spot) => spot.away < closest + WIDTH)
}

/** Everything that counts as the same run or lift as this edge. */
export const wholeLine = (graph: Graph, edge: Edge): Edge[] => {
  const parts = graph.edges.filter((other) => sameLine(edge, other))
  return edge.kind === 'run' ? [...parts, ...bridges(graph, parts)] : parts
}

/** Runs that share a stretch with another run are mapped as two pieces. Stretches up to this long join them. Metres. */
const SHARED = 400

/**
 * Where one piece of a run ends and, a short way down another run, the next piece starts, the
 * stretch between them: so the run is shown, and measured, whole.
 */
function bridges(graph: Graph, parts: Edge[]): Edge[] {
  const ins = new Set(parts.map((part) => part.to))
  const outs = new Set(parts.map((part) => part.from))
  const ends = [...ins].filter((node) => !outs.has(node))
  const starts = new Set([...outs].filter((node) => !ins.has(node)))
  const mine = new Set(parts)
  const found = new Set<Edge>()
  for (const end of ends) {
    // The shortest way down from here to the start of another piece, on other runs.
    const best = new Map<number, { metres: number; via: Edge[] }>([[end, { metres: 0, via: [] }]])
    const queue = [end]
    while (queue.length) {
      queue.sort((a, b) => best.get(a)!.metres - best.get(b)!.metres)
      const node = queue.shift()!
      const { metres, via } = best.get(node)!
      if (node !== end && starts.has(node)) {
        for (const edge of via) found.add(edge)
        break
      }
      for (const edge of graph.edges) {
        if (edge.from !== node || mine.has(edge) || (edge.kind !== 'run' && edge.kind !== 'link')) continue
        const onwards = metres + edge.length
        if (onwards > SHARED || onwards >= (best.get(edge.to)?.metres ?? Infinity)) continue
        best.set(edge.to, { metres: onwards, via: [...via, edge] })
        queue.push(edge.to)
      }
    }
  }
  return [...found]
}
