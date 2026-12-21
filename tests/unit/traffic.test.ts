import { expect, it } from 'vitest'
import { fleet, LANE, loop, placeOn, type Place } from '../../core/traffic'

// A road going east for 200 m, climbing 20 m.
const ROAD: Place[] = [[0, 0, 1000], [100, 0, 1010], [200, 0, 1020]]

it('drives up the right-hand side, round the far end, and back down the other side', () => {
  const { spots, along } = loop(ROAD)
  // Going east with south down the page, the right-hand side is to the south.
  expect(spots[0]).toEqual([0, LANE, 1000])
  expect(spots.at(-1)).toEqual(spots[0])
  expect(spots).toContainEqual([200, LANE, 1020])
  expect(spots).toContainEqual([200, -LANE, 1020])
  // Round past the end, never further than a lane's width.
  expect(Math.max(...spots.map(([east]) => east))).toBeCloseTo(200 + LANE, 1)
  expect(Math.min(...spots.map(([east]) => east))).toBeCloseTo(-LANE, 1)
  expect(along.at(-1)).toBeGreaterThan(2 * Math.hypot(200, 20) + 2 * Math.PI * LANE - 1)
})

it('places a car along the loop, facing the way it goes, and comes round again', () => {
  const road = loop(ROAD)
  const [east, south, up, ahead, aside] = placeOn(road, 50)
  // 50 m along a road climbing one in ten.
  expect(east).toBeCloseTo((50 * 100) / Math.hypot(100, 10), 1)
  expect(south).toBeCloseTo(LANE)
  expect(up).toBeCloseTo(1000 + (50 * 10) / Math.hypot(100, 10), 1)
  expect([ahead, aside]).toEqual([1, 0])
  const total = road.along.at(-1)!
  expect(placeOn(road, 50 + total)).toEqual(placeOn(road, 50))
  // Coming back, it faces west.
  expect(placeOn(road, total - 50)[3]).toBeCloseTo(-1)
})

it('spreads the traffic out, with a bus or two among the cars', () => {
  const cars = fleet(4000, 400, 1)
  expect(cars).toHaveLength(10)
  expect(cars.filter(({ kind }) => kind === 'bus')).toHaveLength(1)
  const gaps = cars.slice(1).map(({ start }, i) => start - cars[i]!.start)
  expect(Math.min(...gaps)).toBeGreaterThan(150)
  expect(fleet(50, 400, 0)).toHaveLength(1)
})
