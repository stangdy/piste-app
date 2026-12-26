import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { canFetch } from '../../app/official'
import type { Platform } from '../../app/platform/types'
import { createDrawnMap } from '../../core/drawn-map'
import type { ResortPack } from '../../core/resort'

const pack: ResortPack = JSON.parse(readFileSync('resorts/tignes/pack.json', 'utf8'))
const official = pack.official!
const map = createDrawnMap(official.traces)

describe('a drawing taken from a PDF', { timeout: 60_000 }, () => {
  it('puts someone on a run or lift on its drawn line', () => {
    const misses = official.traces.flat().map(([lat, lon, x, y]) => {
      const spot = map.place({ lat, lon })
      return Math.hypot(spot.x - x, spot.y - y)
    })
    // Where runs share ground, or a lift passes over one, either drawn line will do.
    expect(misses.filter((miss) => miss > 25).length / misses.length).toBeLessThan(0.005)
    expect(Math.max(...misses)).toBeLessThan(70)
  })

  it('keeps every matched point on the sheet', () => {
    for (const [, , x, y] of official.traces.flat()) {
      expect(x > 0 && x < official.width && y > 0 && y < official.height).toBe(true)
    }
  })

  it('has the same shape as the part of the page it is drawn from', () => {
    expect(official.width / official.height).toBeCloseTo(official.page!.width / official.page!.height, 2)
  })

  it('is only offered where the device can draw a PDF', () => {
    expect(canFetch({} as Platform, official)).toBe(false)
    expect(canFetch({ pdf: { draw: async () => new Blob() } } as unknown as Platform, official)).toBe(true)
    expect(canFetch({} as Platform, null)).toBe(false)
  })
})
