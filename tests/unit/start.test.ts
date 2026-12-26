import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import { destination, distance } from '../../core/geo'
import { nearestRuns } from '../../core/locate'
import type { ResortPack } from '../../core/resort'
import { mainLifts, nearestLift } from '../../core/route'
import { BESIDE, REACH, startFor } from '../../core/start'

const { graph }: ResortPack = JSON.parse(readFileSync('resorts/sainte-foy/pack.json', 'utf8'))
/** Places all round the foot of every main lift, near and far. */
const around = mainLifts(graph).flatMap((lift) => [0, 60, 120, 180, 240, 300].flatMap((turn) => [30, 100, 200, 350, 900].map((metres) => destination(lift.path[0]!, metres, turn))))

it('starts from the run or lift they are on', () => {
  const on = { edge: 3, along: 20, away: 5 }
  expect(startFor(graph, graph.edges[3]!.path[0]!, on)).toEqual({ spot: on, here: true })
})

it('starts from the lowest main lift, away from the resort', () => {
  const start = startFor(graph, null, null)!
  expect(start.here).toBe(false)
  const height = graph.edges[start.spot.edge]!.path[0]!.ele
  for (const lift of mainLifts(graph)) expect(lift.path[0]!.ele).toBeGreaterThanOrEqual(height)
})

it('starts where they are beside a run, and otherwise at the nearest lift, if it is close enough', () => {
  const seen = { beside: 0, lift: 0 }
  for (const at of around) {
    const run = Math.min(...nearestRuns(graph, at, REACH).map((spot) => spot.away))
    const lift = nearestLift(graph, at)!
    const start = startFor(graph, at, null)!
    if (run <= BESIDE) {
      seen.beside++
      expect(start.here).toBe(true)
      expect(start.spot.away).toBeCloseTo(run, 5)
    } else if (lift.away <= REACH || run === Infinity) {
      seen.lift++
      expect(start).toEqual({ spot: lift, here: false })
      expect(distance(at, graph.edges[start.spot.edge]!.path[0]!)).toBeCloseTo(lift.away, 5)
    } else expect(start.here).toBe(true)
  }
  expect(seen.beside).toBeGreaterThan(0)
  expect(seen.lift).toBeGreaterThan(0)
})

it('starts at the nearest run within reach, when they choose where they are', () => {
  for (const at of around) {
    const run = Math.min(...nearestRuns(graph, at, REACH).map((spot) => spot.away))
    expect(startFor(graph, at, null, true)!.here).toBe(run <= REACH)
  }
})
