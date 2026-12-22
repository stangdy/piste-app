import { distance } from './geo.ts'

/**
 * Height from the phone's barometer. It measures changes in height to within a metre or so,
 * far better than GPS, but drifts with the weather. So it is tied to the map's own heights
 * whenever it is clear where someone is, and used to tell apart runs and lifts that are
 * close on the map but at different heights.
 */

/** Weight given to each new tie to the map: enough to follow the weather, not so much that one poor match pulls it off. */
const SETTLE = 0.2

export interface HeightGauge {
  /** Each new barometer reading: metres climbed since it started, negative for down. */
  reading(climbed: number): void
  /** Where it is clear where someone is: the map's height of the ground there. */
  tie(ground: number): void
  /** Height above the sea in metres, once tied to the map at least once; otherwise null. */
  height(): number | null
}

export function createHeightGauge(): HeightGauge {
  let climbed: number | null = null
  let offset: number | null = null
  return {
    reading(metres) {
      climbed = metres
    },
    tie(ground) {
      if (climbed === null) return
      const fresh = ground - climbed
      offset = offset === null ? fresh : offset + (fresh - offset) * SETTLE
    },
    height: () => (climbed === null || offset === null ? null : climbed + offset),
  }
}

/** The map's height at a point on a path, from the heights of its two ends. */
export const heightAlong = (path: readonly { ele: number }[], segment: number, t: number): number => {
  const a = path[segment]!.ele
  const b = (path[segment + 1] ?? path[segment]!).ele
  return a + (b - a) * t
}

/** The map's height this many metres along a path. */
export function heightAt(path: readonly ({ ele: number } & { lat: number; lon: number })[], metres: number): number {
  let left = metres
  for (let i = 0; i < path.length - 1; i++) {
    const step = distance(path[i]!, path[i + 1]!)
    if (left <= step) return heightAlong(path, i, step === 0 ? 0 : left / step)
    left -= step
  }
  return path.at(-1)!.ele
}
