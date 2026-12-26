import { describe, expect, it } from 'vitest'
import { daylight, heightAt, inSun, shadeOver, sunAlong, sunAt, sunnySpells, type HeightGrid, heightOn } from '../../core/sun.ts'

const PLACE = { lat: 45.58, lon: 6.9 }
const HOUR = 3_600_000

/** The sun's highest point of a day, searched minute by minute. */
function noon(day: string) {
  const start = Date.parse(`${day}T00:00:00Z`)
  let best = { time: start, sky: sunAt(start, PLACE) }
  for (let time = start; time < start + 24 * HOUR; time += 60_000) {
    const sky = sunAt(time, PLACE)
    if (sky.altitude > best.sky.altitude) best = { time, sky }
  }
  return best
}

/** Flat ground at 1,000 m, 10 km across, with whatever else is asked for. */
function grid(shape: (north: number, east: number) => number = () => 0): HeightGrid {
  const [columns, rows] = [201, 201]
  const box = [PLACE.lat - 0.045, PLACE.lon - 0.064, PLACE.lat + 0.045, PLACE.lon + 0.064] as HeightGrid['box']
  const heights = new Float32Array(columns * rows)
  for (let row = 0; row < rows; row++) {
    for (let column = 0; column < columns; column++) {
      // Metres from the middle.
      const north = (0.5 - row / (rows - 1)) * 10_000
      const east = (column / (columns - 1) - 0.5) * 10_000
      heights[row * columns + column] = 1000 + shape(north, east)
    }
  }
  return { box, columns, rows, heights }
}

describe('sunAt', () => {
  it('is due south at its highest, as high as the latitude allows', () => {
    const equinox = noon('2027-03-21')
    expect(equinox.sky.altitude).toBeCloseTo(90 - PLACE.lat, 0)
    expect(equinox.sky.azimuth).toBeCloseTo(180, 0)
    // East of Greenwich, and on a day when clocks run a little ahead of the sun.
    expect(new Date(equinox.time).toISOString().slice(11, 16)).toMatch(/^11:(3[5-9]|4\d)$/)
    expect(noon('2026-12-21').sky.altitude).toBeCloseTo(90 - PLACE.lat - 23.44, 0)
    expect(noon('2027-06-21').sky.altitude).toBeCloseTo(90 - PLACE.lat + 23.44, 0)
  })

  it('rises in the south-east in winter and sets in the south-west', () => {
    const day = daylight(Date.parse('2026-12-21T00:00:00Z'), PLACE)!
    expect(sunAt(day.rise, PLACE).azimuth).toBeGreaterThan(110)
    expect(sunAt(day.rise, PLACE).azimuth).toBeLessThan(135)
    expect(sunAt(day.set, PLACE).azimuth).toBeGreaterThan(225)
    // A little under nine hours, as the shortest day is here.
    expect((day.set - day.rise) / HOUR).toBeCloseTo(8.7, 0)
  })

  it('finds no daylight near the pole in winter', () => {
    expect(daylight(Date.parse('2026-12-21T00:00:00Z'), { lat: 85, lon: 0 })).toBeNull()
  })
})

describe('heightAt', () => {
  it('blends between the points and knows where the grid ends', () => {
    const slope = grid((_, east) => east / 10)
    expect(heightAt(slope, PLACE)).toBeCloseTo(1000, 0)
    expect(heightAt(slope, { lat: PLACE.lat, lon: PLACE.lon + 0.032 })).toBeCloseTo(1250, -1)
    expect(heightAt(slope, { lat: 0, lon: 0 })).toBeNaN()
  })
})

describe('inSun', () => {
  const east = { azimuth: 90, altitude: 10 }
  it('lights flat ground whenever the sun is up', () => {
    expect(inSun(grid(), PLACE, east)).toBe(true)
    expect(inSun(grid(), PLACE, { azimuth: 90, altitude: -1 })).toBe(false)
  })

  it('is in the shadow of a ridge between it and the sun', () => {
    // A ridge 500 m high, 1 km to the east.
    const ridge = grid((_, e) => (Math.abs(e - 1000) < 150 ? 500 : 0))
    expect(inSun(ridge, PLACE, east)).toBe(false)
    // Higher in the sky, the sun clears it.
    expect(inSun(ridge, PLACE, { azimuth: 90, altitude: 30 })).toBe(true)
    // From the other side, the ridge doesn't matter.
    expect(inSun(ridge, PLACE, { azimuth: 270, altitude: 10 })).toBe(true)
  })

  it('still sees a far, high peak just tall enough to hide a low sun', () => {
    // The highest point anywhere, 4 km to the east: 800 m up at 4 km is just over 11° high.
    const peak = grid((_, e) => (Math.abs(e - 4000) < 100 ? 800 : 0))
    expect(inSun(peak, PLACE, { azimuth: 90, altitude: 10 })).toBe(false)
    expect(inSun(peak, PLACE, { azimuth: 90, altitude: 12 })).toBe(true)
  })

  it('leaves a slope facing away from a low sun in its own shade', () => {
    // Rising 40 m in every 100 m to the east, so facing west: steeper than a sun 10° up.
    const slope = grid((_, e) => e * 0.4)
    expect(inSun(slope, PLACE, { azimuth: 270, altitude: 10 })).toBe(true)
    expect(inSun(slope, PLACE, { azimuth: 90, altitude: 10 })).toBe(false)
    expect(inSun(grid((_, e) => -e * 0.4), PLACE, { azimuth: 90, altitude: 10 })).toBe(true)
  })
})

describe('shadeOver', () => {
  it('marks the strip beside a ridge, on the side away from the sun', () => {
    const ridge = grid((_, e) => (Math.abs(e) < 150 ? 500 : 0))
    const box = [PLACE.lat - 0.01, PLACE.lon - 0.03, PLACE.lat + 0.01, PLACE.lon + 0.03] as HeightGrid['box']
    const shade = shadeOver(box, 12, 4, ridge, { azimuth: 90, altitude: 20 })
    const row = [...shade.slice(0, 12)]
    // Each cell is about 390 m wide. West of the ridge, out to about 1.4 km, is in shade; east of it is lit.
    expect(row.slice(0, 2)).toEqual([0, 0])
    expect(row.slice(2, 6)).toEqual([1, 1, 1, 1])
    expect(row.slice(6)).toEqual([0, 0, 0, 0, 0, 0])
  })
})

describe('sunAlong and sunnySpells', () => {
  it('follows the shade off a run as the sun climbs, and finds the sunny spell', () => {
    const ridge = grid((_, e) => (Math.abs(e - 1000) < 150 ? 300 : 0))
    const run = [PLACE, { lat: PLACE.lat + 0.002, lon: PLACE.lon }]
    const start = Date.parse('2026-12-21T07:00:00Z')
    const times = Array.from({ length: 10 }, (_, i) => start + i * HOUR)
    const shares = sunAlong(ridge, run, times, PLACE)
    // Dark, then in the ridge's shadow, then in the sun until it sets.
    expect(shares[0]).toBe(0)
    expect(shares[1]).toBe(0)
    expect(shares[5]).toBe(1)
    expect(shares[9]).toBe(0)
    const spells = sunnySpells(times, shares)
    expect(spells).toHaveLength(1)
    expect(spells[0]![0]).toBeGreaterThan(times[1]!)
    expect(spells[0]![1]).toBeLessThan(times[9]!)
  })

  it('pairs up separate spells', () => {
    expect(sunnySpells([1, 2, 3, 4, 5], [1, 1, 0, 0.6, 0])).toEqual([[1, 2], [4, 4]])
  })
})

describe('the height at a place', () => {
  const grid = { box: [45, 6, 46, 7] as [number, number, number, number], columns: 2, rows: 2, heights: new Float32Array([1000, 2000, 3000, NaN]) }

  it('is found between the points of the grid', () => {
    expect(heightOn({ ...grid, heights: new Float32Array([1000, 2000, 3000, 4000]) }, { lat: 45.5, lon: 6.5 })).toBeCloseTo(2500)
    expect(heightOn({ ...grid, heights: new Float32Array([1000, 2000, 3000, 4000]) }, { lat: 46, lon: 6 })).toBeCloseTo(1000)
  })

  it('is not made up beyond the grid, or where it has a gap', () => {
    expect(heightOn(grid, { lat: 47, lon: 6.5 })).toBeUndefined()
    expect(heightOn(grid, { lat: 45.5, lon: 6.5 })).toBeUndefined()
  })
})
