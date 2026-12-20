import { bearing, pathLength, stretch } from './geo.ts'
import { turnTowards } from './heading.ts'
import type { LatLon } from './types.ts'

/** A ride shows everything in a minute or so: no slower than this, and no longer than this. Metres per second, and seconds. */
const SLOWEST = 40
const LONGEST = 90
/** People face where they are heading, not along every small bend. Metres. */
const LOOK_AHEAD = 40
/** How much of each turn is made a second. */
const TURNING = 2

export interface Moment {
  at: LatLon
  course: number
  /** Metres covered. */
  along: number
  done: boolean
}

/** A pretend trip along a route, much faster than the real thing. Call with the seconds since the last call, and how many times the usual speed to go. */
export function createRide(path: readonly LatLon[]): (seconds: number, pace?: number) => Moment {
  const length = pathLength(path)
  const speed = Math.max(SLOWEST, length / LONGEST)
  const at = (along: number) => stretch(path, Math.max(0, along - 1), Math.min(length, Math.max(1, along))).at(-1)!
  const ahead = (along: number) => {
    const from = Math.max(0, Math.min(along, length - LOOK_AHEAD))
    return bearing(at(from), at(Math.min(length, from + LOOK_AHEAD)))
  }
  let along = 0
  let course = ahead(0)
  return (real, pace = 1) => {
    const seconds = real * pace
    along = Math.min(length, along + speed * seconds)
    course = turnTowards(course, ahead(along), Math.min(1, seconds * TURNING))
    return { at: along === 0 ? path[0]! : at(along), course, along, done: along >= length }
  }
}
