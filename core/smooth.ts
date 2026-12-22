import type { Point } from './graph.ts'
import { distance } from './geo.ts'

/** How far back from a corner its curve may start, at most. Metres. */
const REACH = 10

/**
 * A line with its corners rounded off, by cutting each one twice over (Chaikin's way). Its ends stay where
 * they are, so lines that meet still meet. A cut starts a quarter of the way along a stretch, but never more
 * than a few metres from the corner, so a long straight keeps its line and only the bend itself changes.
 */
export function rounded<T extends Point>(path: readonly T[], times = 2): T[] {
  let line = [...path]
  for (let pass = 0; pass < times && line.length > 2; pass++) {
    const next: T[] = [line[0]!]
    for (let i = 0; i < line.length - 1; i++) {
      const a = line[i]!
      const b = line[i + 1]!
      const metres = distance(a, b)
      const share = metres === 0 ? 0 : Math.min(0.25, REACH / metres)
      // At each end of the stretch, a point a little in from it; not at the line's own two ends.
      if (i > 0) next.push(between(a, b, share))
      if (i < line.length - 2) next.push(between(a, b, 1 - share))
    }
    next.push(line.at(-1)!)
    line = next
  }
  return line
}

const between = <T extends Point>(a: T, b: T, share: number): T => ({
  ...a,
  lat: a.lat + (b.lat - a.lat) * share,
  lon: a.lon + (b.lon - a.lon) * share,
  ele: a.ele + (b.ele - a.ele) * share,
})
