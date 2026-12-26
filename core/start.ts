import type { Graph } from './graph.ts'
import { nearestRuns, type Spot } from './locate.ts'
import { mainLifts, nearestLift } from './route.ts'
import type { LatLon } from './types.ts'

/** Off the pistes, routes can start at the nearest run or lift, if it is this close. Metres. */
export const REACH = 500
/** This close to a run counts as on it: GPS may be out by as much, or they have stopped at the side. Metres. */
export const BESIDE = 50

export interface Start {
  spot: Spot
  /** From where they are, rather than from a lift. */
  here: boolean
}

/**
 * Where a route starts unless they choose: where they are, if that is on or beside a run or lift; or else the
 * nearest lift. Away from the resort, its lowest main lift. `asked` is for having chosen where they are:
 * then any run within reach will do. `on` is the run or lift they are on, if any.
 */
export function startFor(graph: Graph, fix: LatLon | null, on: Spot | null, asked = false): Start | null {
  if (!fix) {
    const lifts = mainLifts(graph)
    if (lifts.length === 0) return null
    const lowest = lifts.reduce((a, b) => (b.path[0]!.ele < a.path[0]!.ele ? b : a))
    return { spot: { edge: graph.edges.indexOf(lowest), along: 0, away: 0 }, here: false }
  }
  if (on) return { spot: on, here: true }
  const run = nearestRuns(graph, fix, REACH).sort((a, b) => a.away - b.away)[0]
  if (run && (asked || run.away <= BESIDE)) return { spot: run, here: true }
  const lift = nearestLift(graph, fix)
  // A run close by is better than a lift a long walk away.
  if (run && (!lift || lift.away > REACH)) return { spot: run, here: true }
  return lift && { spot: lift, here: false }
}
