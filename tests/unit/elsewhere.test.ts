import { expect, it } from 'vitest'
import { anchorFor, elsewhere } from '../../core/elsewhere'
import { distance } from '../../core/geo'

const run = { lat: 45.58, lon: 6.9 }
const at = (lat: number, lon: number) => ({ lat, lon, accuracy: 5, altitude: 120, course: 90, speed: 1, time: 1 })

it('shows two phones far from the mountains as far apart as they are, near the run', () => {
  const [a, b] = [at(52.0051, 1.0052), at(52.0061, 1.0082)]
  expect(anchorFor(a)).toEqual(anchorFor(b))
  const [there, too] = [elsewhere(a, anchorFor(a), run), elsewhere(b, anchorFor(b), run)]
  expect(Math.abs(distance(there, too) - distance(a, b))).toBeLessThan(1)
  expect(distance(there, run)).toBeLessThan(1500)
  // Its height at home says nothing about the mountain.
  expect(there.altitude).toBeNull()
  expect(there.course).toBe(90)
})

it('leaves them alone near the resort', () => {
  const fix = at(45.6, 6.95)
  expect(elsewhere(fix, anchorFor(fix), run)).toBe(fix)
})
