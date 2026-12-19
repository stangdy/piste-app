import { expect, it } from 'vitest'
import { circle, destination, distance, insideBox, insidePolygon, nearestOnPath } from '../../core/geo'

const square = [{ lat: 0, lon: 0 }, { lat: 0, lon: 1 }, { lat: 1, lon: 1 }, { lat: 1, lon: 0 }, { lat: 0, lon: 0 }]

it('measures distance', () => {
  // A degree of latitude is 111.2 km; a degree of longitude at 60° north is half that.
  expect(distance({ lat: 45, lon: 6 }, { lat: 46, lon: 6 })).toBeCloseTo(111_195, -1)
  expect(distance({ lat: 60, lon: 6 }, { lat: 60, lon: 7 })).toBeCloseTo(55_597, -2)
})

it('finds the nearest point on a path', () => {
  const path = [{ lat: 45, lon: 6 }, { lat: 45, lon: 6.01 }, { lat: 45.01, lon: 6.01 }]
  const near = nearestOnPath({ lat: 45.001, lon: 6.005 }, path)!
  expect(near.segment).toBe(0)
  expect(near.t).toBeCloseTo(0.5)
  expect(near.distance).toBeCloseTo(111.2, 0)
  expect(nearestOnPath({ lat: 44, lon: 5 }, path)!.point).toEqual(path[0])
})

it('tells inside from outside', () => {
  expect(insidePolygon({ lat: 0.5, lon: 0.5 }, square)).toBe(true)
  expect(insidePolygon({ lat: 1.5, lon: 0.5 }, square)).toBe(false)
})

it('draws a closed circle of the right size', () => {
  const centre = { lat: 45.58, lon: 6.89 }
  const ring = circle(centre, 50)
  expect(ring.at(-1)).toEqual(ring[0])
  for (const p of ring) expect(distance(centre, p)).toBeCloseTo(50, 1)
  expect(destination(centre, 50, 90).lon).toBeGreaterThan(centre.lon)
})

it('tells whether a point is in a box', () => {
  expect(insideBox({ lat: 1, lon: 1 }, [0, 0, 2, 2])).toBe(true)
  expect(insideBox({ lat: 1, lon: 3 }, [0, 0, 2, 2])).toBe(false)
})
