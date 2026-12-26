import { readFileSync } from 'node:fs'
import { describe, expect, test } from 'vitest'
import { leanOver } from '../../core/ride-over.ts'

const flat = Array.from({ length: 41 }, () => 2000)
/** A ridge this high, a kilometre behind the place looked at. */
const ridge = (height: number) => flat.map((ground, i) => ground + Math.max(0, height - Math.abs(i * 50 - 1000)))
const sight = (ground: (number | undefined)[], away: number) => ({ ground, apart: 50, from: 2000, away })

describe('riding over a mountain in the way', () => {
  test('leans back as far as wanted where nothing is in the way', () => {
    expect(leanOver(sight(flat, 2000), 66)).toBe(66)
  })

  test('takes no notice of a mountain behind the camera', () => {
    expect(leanOver(sight(ridge(800), 200), 66)).toBe(66)
  })

  test('rises to see over a ridge in between', () => {
    const lean = leanOver(sight(ridge(800), 2000), 66)
    expect(lean).toBeLessThan(52)
    expect(lean).toBeGreaterThan(35)
  })

  test('rises bit by bit as it backs into the ridge, never all at once', () => {
    let before = 66
    for (let away = 400; away <= 2200; away += 10) {
      const lean = leanOver(sight(ridge(800), away), 66)
      expect(Math.abs(lean - before)).toBeLessThan(3)
      before = lean
    }
  })

  test('makes do where the ground is not known yet', () => {
    expect(leanOver(sight(flat.map(() => undefined), 2000), 66)).toBe(66)
  })

  test('never looks straight down', () => {
    expect(leanOver(sight(ridge(9000), 2000), 66)).toBe(20)
  })
})

test('the map library still has the parts this steers by, or the camera would quietly go straight back again', () => {
  const library = readFileSync(new URL('../../node_modules/maplibre-gl/dist/maplibre-gl.mjs', import.meta.url), 'utf8')
  for (const part of ['_camera', 'applyUpdatedState', 'isHoldingElevation']) expect(library).toContain(part)
})
