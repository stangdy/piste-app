import { expect, it } from 'vitest'
import { CABLE, cabinsOn, carpetPace, carsOn, hang, hangOn, PASSING, shuttle, SIDE, sideOf, track, type Spot } from '../../core/cable'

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

it('runs a funicular\'s two cars against each other: up and down, passing halfway, waiting at the ends', () => {
  // 300 m at 10 m a second, waiting 20 seconds at each end.
  expect(shuttle(300, 10, 20, 0)).toEqual([0, 300])
  expect(shuttle(300, 10, 20, 19)).toEqual([0, 300])
  expect(shuttle(300, 10, 20, 35)).toEqual([150, 150])
  expect(shuttle(300, 10, 20, 50)).toEqual([300, 0])
  expect(shuttle(300, 10, 20, 69)).toEqual([300, 0])
  expect(shuttle(300, 10, 20, 85)).toEqual([150, 150])
  // Round again after both trips and both waits.
  expect(shuttle(300, 10, 20, 100 + 35)).toEqual([150, 150])
})

it('puts a funicular\'s cars either side of its track, facing uphill', () => {
  const rails = track(PYLONS)
  expect(rails.spots.every((spot) => spot[3] === 0)).toBe(true)
  const out: number[] = []
  carsOn(rails, [50, 150], out)
  expect(out).toHaveLength(12)
  const [x0, y0, z0, , dx0, dy0] = out
  expect(near(x0!, 50 * Math.cos(Math.atan2(30, 100)))).toBe(true)
  expect(y0).toBeCloseTo(PASSING)
  expect(z0).toBeCloseTo(1500 + 50 * Math.sin(Math.atan2(30, 100)))
  expect([dx0, dy0]).toEqual([1, 0])
  // The other car, on the other side, still facing uphill.
  expect(out[7]).toBeCloseTo(-PASSING)
  expect([out[10], out[11]]).toEqual([1, 0])
})

it('hangs a cable car\'s two cabins on opposite sides, one at the bottom as the other is at the top', () => {
  const [loop] = hang(PYLONS)
  const side = sideOf(loop)
  // Up the first side, then over the top: a little longer than the ground, as the cable sags.
  expect(side).toBeGreaterThan(Math.hypot(200, 60) - 1)
  expect(side).toBeLessThan(Math.hypot(200, 60) + 10)
  const out: number[] = []
  cabinsOn(loop, 0, out)
  expect(out).toHaveLength(12)
  // One at the bottom going up, on its side of the lift; the other at the top coming down, on the other.
  expect(out.slice(0, 3)).toEqual([0, SIDE, 1500])
  expect(out[4]).toBeGreaterThan(0)
  expect(out[6]).toBeCloseTo(200, 0)
  expect(out[7]).toBeCloseTo(-SIDE, 0)
  expect(out[10]).toBeLessThan(0)
  const middle: number[] = []
  cabinsOn(loop, side / 2, middle)
  // Halfway, they pass.
  expect(middle[0]).toBeCloseTo(middle[6]!, -1)
})

it('runs a carpet at the pace the map gives it, unless no carpet goes that fast', () => {
  expect(carpetPace(0.55)).toBe(0.55)
  expect(carpetPace(1)).toBe(1)
  expect(carpetPace(2.5)).toBe(0.7)
})
