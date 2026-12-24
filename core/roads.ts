import { distance, nearestOnPath } from './geo.ts'
import type { Road } from './resort.ts'
import type { LatLon } from './types.ts'

/** A road this close to a run, in metres, may be the run itself. */
export const NEAR_RUN = 10
/**
 * Metres a road must stay that close to a run to count as running along it. Shorter than this
 * is a road crossing the run, which stays.
 */
export const ALONG_RUN = 40
/** Metres between the points the road is checked at. */
const STEP = 2

interface Sample extends LatLon {
  ele: number
  /** Metres along the road. */
  along: number
  /** One of the road's own points, not one added for checking. */
  own: boolean
  near: boolean
}

/**
 * The roads without the stretches that run along a run. Many roads open to cars in summer are
 * pistes in winter, and traffic must not drive down them. A road is cut where it stays within
 * `near` metres of a run for at least `along` metres; what is left of it becomes separate roads.
 */
export function roadsOffRuns(roads: readonly Road[], runs: readonly (readonly LatLon[])[], near = NEAR_RUN, along = ALONG_RUN): Road[] {
  // Each run with a box around it, so most runs are passed over at a glance.
  const boxed = runs.filter((run) => run.length >= 2).map((run) => {
    const lats = run.map((p) => p.lat)
    const lons = run.map((p) => p.lon)
    return { run, box: [Math.min(...lats), Math.min(...lons), Math.max(...lats), Math.max(...lons)] as const }
  })
  const isNear = (p: LatLon) => {
    const dLat = near / 111_000
    const dLon = dLat / Math.cos((p.lat * Math.PI) / 180)
    return boxed.some(({ run, box: [south, west, north, east] }) =>
      p.lat >= south - dLat && p.lat <= north + dLat && p.lon >= west - dLon && p.lon <= east + dLon && nearestOnPath(p, run)!.distance <= near,
    )
  }

  return roads.flatMap((road) => {
    const samples = sample(road.path)
    for (const s of samples) s.near = isNear(s)
    // Mark the long near stretches as cut.
    const cut = samples.map(() => false)
    for (let i = 0; i < samples.length; ) {
      if (!samples[i]!.near) {
        i++
        continue
      }
      let j = i
      while (j + 1 < samples.length && samples[j + 1]!.near) j++
      if (samples[j]!.along - samples[i]!.along >= along) for (let k = i; k <= j; k++) cut[k] = true
      i = j + 1
    }
    if (!cut.includes(true)) return [road]
    // What is left, keeping the road's own points and the ends of each piece.
    const pieces: Road[] = []
    for (let i = 0; i < samples.length; ) {
      if (cut[i]) {
        i++
        continue
      }
      let j = i
      while (j + 1 < samples.length && !cut[j + 1]) j++
      const kept = samples.slice(i, j + 1).filter((s, n, all) => s.own || n === 0 || n === all.length - 1)
      if (kept.length >= 2) pieces.push({ main: road.main, path: kept.flatMap((s) => [s.lat, s.lon, s.ele]) })
      i = j + 1
    }
    return pieces
  })
}

/** The road's points, with more in between so that none are further apart than STEP. */
function sample(path: readonly number[]): Sample[] {
  const out: Sample[] = []
  for (let i = 0; i + 2 < path.length; i += 3) {
    const b = { lat: path[i]!, lon: path[i + 1]!, ele: path[i + 2]! }
    const a = out.at(-1)
    if (!a) {
      out.push({ ...b, along: 0, own: true, near: false })
      continue
    }
    const size = distance(a, b)
    const steps = Math.max(1, Math.ceil(size / STEP))
    for (let n = 1; n <= steps; n++) {
      const t = n / steps
      out.push({
        lat: a.lat + (b.lat - a.lat) * t,
        lon: a.lon + (b.lon - a.lon) * t,
        ele: a.ele + (b.ele - a.ele) * t,
        along: a.along + size * t,
        own: n === steps,
        near: false,
      })
    }
  }
  return out
}
