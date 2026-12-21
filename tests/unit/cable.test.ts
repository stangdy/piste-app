import { expect, it } from 'vitest'
import { CABLE, hang, hangOn, SIDE, type Spot } from '../../core/cable'

// Going east for 200 m, up 60 m, over a pylon half-way.
const PYLONS: Spot[] = [[0, 0, 1500, 0], [100, 0, 1530, 0], [200, 0, 1560, 0]]
const near = (a: number, b: number) => Math.abs(a - b) < 1e-9

it('hangs one loop: up one side, round the wheel at the top, down the other and round at the bottom', () => {
  const [loop] = hang(PYLONS)
  const { spots } = loop
  expect(spots[0]).toEqual([0, SIDE, 1500, CABLE])
  expect(spots.at(-1)).toEqual(spots[0])
  // Up the right-hand side, held up at the pylons and sagging between them.
  const up = spots.filter(([, south]) => south === SIDE)
  expect(spots).toContainEqual([200, SIDE, 1560, CABLE])
  expect(Math.min(...up.map((spot) => spot[3]))).toBeLessThan(CABLE - 1)
  // Round the far side of each wheel, never further out than it.
  expect(Math.max(...spots.map(([east]) => east))).toBeCloseTo(200 + SIDE, 1)
  expect(Math.min(...spots.map(([east]) => east))).toBeCloseTo(-SIDE, 1)
  expect(spots.some(([east, south]) => near(east, 200) && near(south, -SIDE))).toBe(true)
  expect(loop.along.at(-1)).toBeGreaterThan(2 * Math.hypot(200, 60) + 2 * Math.PI * SIDE - 1)
})

it('spaces the chairs evenly all the way round, and carries them along with no gap', () => {
  const [loop] = hang(PYLONS)
  const total = loop.along.at(-1)!
  const places = (moved: number) => {
    const out: number[] = []
    hangOn(loop, { apart: 40 }, moved, out)
    return Array.from({ length: out.length / 6 }, (_, i) => out.slice(i * 6, i * 6 + 6))
  }
  const still = places(0)
  const count = Math.round(total / 40)
  expect(still).toHaveLength(count)
  expect(places(10)[0]![0]).toBeGreaterThan(still[0]![0]!)
  // After one gap, each chair is where the next one was, and the last has come round to the first.
  const key = (chair: number[]) => chair.map((value) => value.toFixed(6)).join()
  expect(new Set(places(total / count).map(key))).toEqual(new Set(still.map(key)))
  // Those going up head up the lift; those coming down head back.
  for (const chair of still) {
    if (near(chair[1]!, SIDE)) expect(chair[4]).toBeCloseTo(1)
    if (near(chair[1]!, -SIDE)) expect(chair[4]).toBeCloseTo(-1)
  }
})
