import { readdirSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { destination, distance, nearestOnPath } from '../../core/geo'
import type { ResortPack, Road } from '../../core/resort'
import { ALONG_RUN, NEAR_RUN, roadsOffRuns } from '../../core/roads'
import type { LatLon } from '../../core/types'

const start = { lat: 45.5, lon: 6.9 }
/** A straight run 600 m long, heading east. */
const run = [start, destination(start, 300, 90), destination(start, 600, 90)]
const road = (main: boolean, ...points: LatLon[]): Road => ({ main, path: points.flatMap((p, i) => [p.lat, p.lon, 1500 + i]) })
const points = ({ path }: Road) => Array.from({ length: path.length / 3 }, (_, i) => ({ lat: path[3 * i]!, lon: path[3 * i + 1]! }))
const length = (r: Road) => points(r).reduce((sum, p, i, all) => (i ? sum + distance(all[i - 1]!, p) : sum), 0)
/** A point a few metres north of the run, this far along it. */
const beside = (along: number, north = 3) => destination(destination(start, along, 90), north, 0)

describe('roads off runs', () => {
  it('cuts out a road that runs along a run', () => {
    expect(roadsOffRuns([road(true, beside(0), beside(300), beside(600))], [run])).toEqual([])
  })

  it('keeps a road that only crosses a run', () => {
    const crossing = road(false, beside(300, -200), beside(300, 200))
    expect(roadsOffRuns([crossing], [run])).toEqual([crossing])
  })

  it('keeps the part of a road that leaves the run, and whether it is a main road', () => {
    const far = destination(beside(400), 300, 0)
    const [left, ...more] = roadsOffRuns([road(true, beside(100), beside(400), far)], [run])
    expect(more).toEqual([])
    expect(left!.main).toBe(true)
    // The far end is kept as it was, with its height.
    expect(left!.path.slice(-3)).toEqual([far.lat, far.lon, 1502])
    // Cut where it is more than NEAR_RUN from the run: a little under the 300 m that leave it.
    expect(length(left!)).toBeGreaterThan(285)
    expect(length(left!)).toBeLessThan(300)
    for (const p of points(left!).slice(1)) expect(nearestOnPath(p, run)!.distance).toBeGreaterThan(NEAR_RUN - 1)
  })

  it('splits a road that runs along a run in the middle', () => {
    const away = (along: number) => beside(along, 200)
    const pieces = roadsOffRuns([road(false, away(100), beside(100), beside(500), away(500))], [run])
    expect(pieces).toHaveLength(2)
    expect(pieces.every((piece) => !piece.main && length(piece) > 180)).toBe(true)
  })

  it('leaves roads alone where there are no runs', () => {
    const roads = [road(false, beside(0), beside(600))]
    expect(roadsOffRuns(roads, [])).toEqual(roads)
  })
})

/**
 * Each resort's roads, checked against its runs on their own terms: in winter the traffic keeps
 * to roads that are not pistes. Crossings still bring roads near runs, about 20 m each; at Tignes
 * they came to about 270 m when this was written, and before roads were kept off the runs it was
 * over 3,500 m (and at Sainte Foy about 650 m, now about 25 m).
 */
describe.each(readdirSync('resorts'))('the roads of %s', (id) => {
  const pack: ResortPack = JSON.parse(readFileSync(`resorts/${id}/pack.json`, 'utf8'))
  const runs = pack.graph.edges.filter((edge) => edge.kind === 'run').map((edge) => edge.path)
  const stretches: number[] = []
  for (const r of pack.roads) {
    const ps = points(r)
    let near = 0
    for (let i = 1; i < ps.length; i++) {
      const [a, b] = [ps[i - 1]!, ps[i]!]
      const size = distance(a, b)
      const steps = Math.max(1, Math.ceil(size / 2))
      for (let n = 0; n < steps; n++) {
        const t = (n + 0.5) / steps
        const p = { lat: a.lat + (b.lat - a.lat) * t, lon: a.lon + (b.lon - a.lon) * t }
        if (runs.some((path) => nearestOnPath(p, path)!.distance <= NEAR_RUN)) near += size / steps
        else if (near) stretches.push(near), (near = 0)
      }
    }
    if (near) stretches.push(near)
  }

  it('do not run along its runs', () => {
    expect(Math.max(0, ...stretches)).toBeLessThan(ALONG_RUN)
  })

  it('come near its runs for no more than 350 m in all', () => {
    expect(stretches.reduce((sum, metres) => sum + metres, 0)).toBeLessThan(350)
  })
})
