import { expect, it } from 'vitest'
import { distance } from '../../core/geo'
import { rounded } from '../../core/smooth'

// About 111 m a thousandth of a degree north, and about 78 m a thousandth east, at 45° north.
const at = (north: number, east: number, ele = 1000) => ({ lat: 45 + north / 1000, lon: 6 + east / 1000, ele })

it('keeps both ends where they are, so lines that meet still meet', () => {
  const line = [at(0, 0), at(1, 0), at(1, 1), at(2, 1)]
  const smooth = rounded(line)
  expect(smooth[0]).toEqual(line[0])
  expect(smooth.at(-1)).toEqual(line.at(-1))
})

it('leaves a line of two points, and a straight line, as straight as it was', () => {
  expect(rounded([at(0, 0), at(1, 1)])).toEqual([at(0, 0), at(1, 1)])
  for (const point of rounded([at(0, 0), at(1, 0), at(2, 0), at(3, 0)])) expect(point.lon).toBeCloseTo(6, 9)
})

it('rounds a corner off, close to it, and keeps every point near the old line', () => {
  const corner = at(1, 0)
  const smooth = rounded([at(0, 0), corner, at(1, 1.4)])
  expect(smooth.length).toBeGreaterThan(3)
  // The sharp point itself is gone, but the curve passes within a few metres of it.
  expect(smooth.some((point) => distance(point, corner) < 0.5)).toBe(false)
  expect(Math.min(...smooth.map((point) => distance(point, corner)))).toBeLessThan(10)
  // A long straight keeps its line: the curve starts no more than 10 m before the corner.
  const bent = smooth.filter((point) => Math.abs(point.lon - 6) > 1e-9 && point.lat < corner.lat - 1e-9)
  for (const point of bent) expect(distance(point, corner)).toBeLessThan(11)
})

it('carries heights along the curve', () => {
  const smooth = rounded([at(0, 0, 1000), at(1, 0, 900), at(1, 1, 800)])
  for (const point of smooth) expect(point.ele).toBeGreaterThanOrEqual(800)
  for (const point of smooth) expect(point.ele).toBeLessThanOrEqual(1000)
  expect(smooth.some((point) => point.ele > 800 && point.ele < 1000 && point.ele !== 900)).toBe(true)
})
