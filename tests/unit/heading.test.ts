import { describe, expect, it } from 'vitest'
import { facing, headingFromAngles, turnBetween, turnTowards } from '../../core/heading'
import type { Fix } from '../../core/types'

const fix = (course: number | null, speed: number | null, time = 0): Fix => ({ lat: 0, lon: 0, accuracy: 5, altitude: null, course, speed, time })

it('turns the short way round', () => {
  expect(turnBetween(350, 10)).toBe(20)
  expect(turnBetween(10, 350)).toBe(-20)
  expect(turnTowards(350, 10, 0.5)).toBe(0)
})

describe('facing', () => {
  it('trusts GPS when moving and the compass when not', () => {
    expect(facing(90, fix(200, 8), 1000)).toBe(200)
    expect(facing(90, fix(200, 0.5), 1000)).toBe(90)
    expect(facing(90, fix(null, 8), 1000)).toBe(90)
  })
  it('drops an old direction of travel', () => {
    expect(facing(90, fix(200, 8), 60_000)).toBe(90)
    expect(facing(null, fix(200, 8), 60_000)).toBeNull()
    expect(facing(null, null, 0)).toBeNull()
  })
})

it('reads the same direction from a phone held flat, tilted or upright', () => {
  for (const tilt of [0, 30, 60, 90, 110]) expect(headingFromAngles(300, tilt, 0)).toBeCloseTo(60)
  // Rolled a little to one side, it may be slightly out, but not by much.
  expect(Math.abs(turnBetween(headingFromAngles(300, 45, 10), 60))).toBeLessThan(15)
})
