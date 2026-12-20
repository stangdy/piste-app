import { bearing, nearestOnPath, pathLength } from './geo.ts'
import type { Edge, Graph } from './graph.ts'
import { turnBetween } from './heading.ts'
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

const sameLine = (a: Edge, b: Edge) => a.kind === b.kind && (a.name !== null ? a.name === b.name : a.line === b.line)

/**
 * The run or lift someone is on, or null if they are near none. Where lines run
 * close together, it prefers the one that fits their direction, then the one they were on.
 */
export function locate(graph: Graph, fix: Fix, previous: Spot | null = null): Spot | null {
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
export const wholeLine = (graph: Graph, edge: Edge): Edge[] => graph.edges.filter((other) => sameLine(edge, other))
