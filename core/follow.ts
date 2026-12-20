import { bearing, distance, nearestOnPath, pathLength, stretch } from './geo.ts'
import { turnBetween } from './heading.ts'
import type { Piece, Route, Step } from './route.ts'
import type { Fix, LatLon } from './types.ts'

/** Further than this from the route, plus GPS doubt, counts as off it. Metres. */
const OFF_ROUTE = 40
const MOST_DOUBT = 40
/** A single stray reading is not a wrong turn, but this many in a row are. */
const STRAYS = 3
/** This close to the end is there. Metres. */
const ARRIVED = 30
/** How far back the skier can seem to slip, as GPS wobbles. Metres. */
const SLIP = 40
/** Routes cross themselves and run beside lifts, so nearer along the route beats slightly closer. */
const AHEAD = 0.03

export interface Progress {
  state: 'on' | 'off' | 'arrived'
  /** Metres covered along the route. */
  along: number
}

/** Keeps track of someone travelling a route, one reading at a time. */
export function createFollower(path: readonly LatLon[]) {
  const starts = [0]
  for (let i = 1; i < path.length; i++) starts.push(starts[i - 1]! + distance(path[i - 1]!, path[i]!))
  const total = starts.at(-1)!
  let along = 0
  let strays = 0

  return (fix: Fix): Progress => {
    let best = { away: Infinity, along, score: Infinity }
    for (let i = 1; i < path.length; i++) {
      if (starts[i]! < along - SLIP) continue
      const near = nearestOnPath(fix, [path[i - 1]!, path[i]!])!
      const at = starts[i - 1]! + near.t * (starts[i]! - starts[i - 1]!)
      if (at < along - SLIP) continue
      const score = near.distance + Math.max(0, at - along) * AHEAD
      if (score < best.score) best = { away: near.distance, along: at, score }
    }
    if (best.away > OFF_ROUTE + Math.min(fix.accuracy, MOST_DOUBT)) {
      strays++
      return { state: strays >= STRAYS ? 'off' : 'on', along }
    }
    strays = 0
    along = best.along
    return { state: total - along < ARRIVED ? 'arrived' : 'on', along }
  }
}

/** A route cut where the skier is: what they have covered, and what lies ahead. */
export function split({ path, pieces }: Pick<Route, 'path' | 'pieces'>, along: number): { done: LatLon[][]; ahead: Piece[] } {
  if (along <= 0) return { done: [], ahead: [...pieces] }
  let before = 0
  const ahead = pieces.flatMap((piece): Piece[] => {
    const length = pathLength(piece.path)
    const from = along - before
    before += length
    if (from <= 0) return [piece]
    return from < length ? [{ ...piece, path: stretch(piece.path, from, length) }] : []
  })
  return { done: [stretch(path, 0, along)], ahead }
}

/** What is left of a route: its steps from the current one on, and the time. */
export function remaining(route: Route, along: number): { steps: Step[]; metres: number; seconds: number } {
  let before = 0
  const steps = route.steps.flatMap((step): Step[] => {
    const left = before + step.metres - along
    before += step.metres
    // The last few metres of a step are already about the next one.
    if (left <= 10) return []
    const share = Math.min(1, left / step.metres)
    return [{ ...step, metres: step.metres * share, seconds: step.seconds * share }]
  })
  const sum = (pick: (step: Step) => number) => steps.reduce((total, step) => total + pick(step), 0)
  return { steps: steps.length ? steps : route.steps.slice(-1), metres: sum((s) => s.metres), seconds: sum((s) => s.seconds) }
}

/** How far each side of a junction to look for the way the route turns there. Metres. */
const LOOK = 40
/** Anything gentler is straight on. Degrees. */
const GENTLE = 30

/** Which way the route turns this many metres along it. */
export function turnAt(path: readonly LatLon[], along: number): 'left' | 'right' | 'straight' {
  const [before, after] = [stretch(path, Math.max(0, along - LOOK), along), stretch(path, along, along + LOOK)]
  if (before.length < 2 || after.length < 2) return 'straight'
  const turn = turnBetween(bearing(before[0]!, before.at(-1)!), bearing(after[0]!, after.at(-1)!))
  return Math.abs(turn) < GENTLE ? 'straight' : turn < 0 ? 'left' : 'right'
}
