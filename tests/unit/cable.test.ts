import { expect, it } from 'vitest'
import { CABLE, hang, hangOn, SIDE, type Spot } from '../../core/cable'

// Going east for 200 m, up 60 m, over a pylon half-way.
const PYLONS: Spot[] = [[0, 0, 1500, 0], [100, 0, 1530, 0], [200, 0, 1560, 0]]

it('hangs a cable on each side, held up at the pylons and sagging between them', () => {
  const [up, down] = hang(PYLONS)
  expect(up.spots[0]).toEqual([0, SIDE, 1500, CABLE])
  expect(up.spots.at(-1)).toEqual([200, SIDE, 1560, CABLE])
  expect(down.spots[0]![0]).toBe(200)
  expect(down.spots[0]![1]).toBe(-SIDE)
  const above = up.spots.map((spot) => spot[3])
  expect(Math.min(...above)).toBeLessThan(CABLE - 1)
  expect(above.filter((height) => height === CABLE)).toHaveLength(3)
  expect(up.along.at(-1)).toBeGreaterThan(Math.hypot(200, 60))
})

it('spaces the chairs evenly and carries them along', () => {
  const [up] = hang(PYLONS)
  const places = (moved: number) => {
    const out: number[] = []
    hangOn(up, { apart: 40 }, moved, out)
    return Array.from({ length: out.length / 6 }, (_, i) => out.slice(i * 6, i * 6 + 6))
  }
  const still = places(0)
  expect(still).toHaveLength(Math.ceil(up.along.at(-1)! / 40))
  expect(places(10)[0]![0]).toBeGreaterThan(still[0]![0]!)
  // After one gap, each chair is where the next one was.
  expect(places(40)).toEqual(still)
  for (const [, , , , east, south] of still) expect([east, south]).toEqual([1, 0])
})
