import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { createDrawnMap, type Trace } from '../../core/drawn-map'
import { destination } from '../../core/geo'
import { turnBetween } from '../../core/heading'
import type { ResortPack } from '../../core/resort'
import { matchOfficialMap } from '../../pipeline/official'

const read = (name: string) => JSON.parse(readFileSync(`resorts/sainte-foy/${name}`, 'utf8'))
const pack: ResortPack = read('pack.json')
const traces = pack.official!.traces
const map = createDrawnMap(traces)
const apart = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.hypot(a.x - b.x, a.y - b.y)

// Thousands of positions are checked, which takes a while on GitHub.
describe('the official map', { timeout: 60_000 }, () => {
  it('puts someone on a run or lift on its drawn line', () => {
    for (const trace of traces) {
      for (const [lat, lon, x, y] of trace) {
        const spot = map.place({ lat, lon })
        expect(spot.metresFromLine).toBeLessThan(0.5)
        // Where lines share ground, either drawn line will do, and those are drawn close together.
        expect(apart(spot, { x, y })).toBeLessThan(12)
      }
    }
  })

  it('has north to the left of the page overall', () => {
    expect(map.north).toBeGreaterThan(250)
    expect(map.north).toBeLessThan(270)
  })

  it('points up the page for east, as the artist looks from the west', () => {
    for (const trace of traces) {
      const [lat, lon] = trace[trace.length >> 1]!
      expect(Math.abs(turnBetween(0, map.direction({ lat, lon }, 90)))).toBeLessThan(75)
      // Never mirrored: south is always clockwise of east.
      expect(turnBetween(map.direction({ lat, lon }, 90), map.direction({ lat, lon }, 180))).toBeGreaterThan(0)
    }
  })

  it('agrees with itself wherever two lines cross', () => {
    let crossings = 0
    traces.forEach((a, i) => traces.slice(i + 1).forEach((b) => {
      for (const [one, other] of crossingsOf(a, b)) {
        crossings++
        expect(apart(one, other)).toBeLessThan(15)
      }
    }))
    expect(crossings).toBeGreaterThan(12)
  })

  it('covers every lift and all but one named run', () => {
    const missed = pack.graph.edges.filter(
      (edge) => edge.name && map.place(edge.path[edge.path.length >> 1]!).metresFromLine > 10,
    )
    // The resort does not draw this one.
    expect([...new Set(missed.map((edge) => edge.name))]).toEqual(["Natur' Découverte Grand Bois"])
  })

  it('translates any spot on the drawing to the ground and back', () => {
    for (let x = 200; x < 1400; x += 80) {
      for (let y = 240; y < 1040; y += 80) {
        expect(apart(map.toDrawing(map.toGround({ x, y })), { x, y })).toBeLessThan(3)
      }
    }
  })

  it('moves the dot smoothly when leaving a run', () => {
    // Sets off from the middle of every line, in four directions.
    const steps: number[] = []
    for (const trace of traces) {
      const [lat, lon] = trace[trace.length >> 1]!
      for (const bearing of [0, 90, 180, 270]) {
        let last = map.place({ lat, lon })
        for (let metres = 2; metres <= 150; metres += 2) {
          const next = map.place(destination({ lat, lon }, metres, bearing))
          steps.push(apart(last, next))
          last = next
        }
      }
    }
    expect(share(steps, 0.99)).toBeLessThan(10)
    // A few runs pass within metres of each other but are drawn well apart.
    expect(Math.max(...steps)).toBeLessThan(50)
  })

  it('stays close when GPS is 10 m out', () => {
    const misses = traces.flat().flatMap(([lat, lon, x, y]) =>
      [45, 135, 225, 315].map((bearing) => apart(map.place(destination({ lat, lon }, 10, bearing)), { x, y })),
    )
    expect(share(misses, 0.95)).toBeLessThan(8)
  })

  it('finds the run someone taps on the drawing', () => {
    for (const [, , x, y] of traces.flat()) {
      const found = map.onLine({ x: x + 2, y }, 10)!
      // Where drawn lines touch, the tap may mean the other one.
      expect(apart(map.place(found), { x, y })).toBeLessThan(14)
    }
    expect(map.onLine({ x: -500, y: -500 }, 10)).toBeNull()
  })

  it('refuses a match whose run has moved', () => {
    const match = read('official-map.json')
    match.paths[0].from[0] += 0.001
    expect(() => matchOfficialMap(match, pack.graph)).toThrow(/no longer on the map/)
  })
})

/** The value that this share of the numbers stay below. */
const share = (values: number[], part: number) => values.toSorted((a, b) => a - b)[Math.floor(values.length * part)]!

/** Where each line puts every crossing. Lines that only meet at an end are skipped. */
function crossingsOf(a: Trace, b: Trace) {
  const found: [{ x: number; y: number }, { x: number; y: number }][] = []
  for (let i = 1; i < a.length; i++) {
    for (let j = 1; j < b.length; j++) {
      const [p, q, r, s] = [a[i - 1]!, a[i]!, b[j - 1]!, b[j]!]
      const det = (q[0] - p[0]) * (s[1] - r[1]) - (q[1] - p[1]) * (s[0] - r[0])
      const t = ((r[0] - p[0]) * (s[1] - r[1]) - (r[1] - p[1]) * (s[0] - r[0])) / det
      const u = ((r[0] - p[0]) * (q[1] - p[1]) - (r[1] - p[1]) * (q[0] - p[0])) / det
      if (!(t > 0.001 && t < 0.999 && u > 0.001 && u < 0.999)) continue
      const at = (m: Trace[number], n: Trace[number], k: number) => ({ x: m[2] + (n[2] - m[2]) * k, y: m[3] + (n[3] - m[3]) * k })
      found.push([at(p, q, t), at(r, s, u)])
    }
  }
  return found
}
