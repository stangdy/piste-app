import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import { createFollower } from '../../core/follow'
import { distance } from '../../core/geo'
import type { ResortPack } from '../../core/resort'
import { createRide } from '../../core/ride'
import { findRoute, mainLifts, upTo } from '../../core/route'

const { graph }: ResortPack = JSON.parse(readFileSync('resorts/sainte-foy/pack.json', 'utf8'))

it('rides any route to its end in a minute or two, never straying from it', () => {
  const foot = (lift: (typeof graph.edges)[number]) => ({ edge: graph.edges.indexOf(lift), along: 0, away: 0 })
  const lifts = mainLifts(graph)
  for (const from of lifts) {
    for (const to of lifts) {
      if (from === to) continue
      const route = findRoute(graph, foot(from), [foot(to)], upTo('advanced'))!
      const ride = createRide(route.path)
      const follow = createFollower(route.path)
      let moment = ride(0)
      expect(distance(moment.at, route.path[0]!)).toBeLessThan(1)
      let seconds = 0
      let state = 'on'
      while (!moment.done && seconds < 200) {
        moment = ride(0.25)
        seconds += 0.25
        state = follow({ ...moment.at, accuracy: 5, altitude: null, course: moment.course, speed: 10, time: 0 }).state
        expect(state).not.toBe('off')
      }
      expect(seconds).toBeLessThanOrEqual(91)
      expect(state).toBe('arrived')
      expect(distance(moment.at, route.path.at(-1)!)).toBeLessThan(1)
    }
  }
})

it('goes as fast as asked', () => {
  const path = [{ lat: 45.57, lon: 6.9 }, { lat: 45.58, lon: 6.9 }]
  const [usual, fast, slow] = [createRide(path), createRide(path), createRide(path)]
  const along = usual(1).along
  expect(fast(1, 4).along).toBeCloseTo(along * 4)
  expect(slow(1, 0.25).along).toBeCloseTo(along / 4)
})
