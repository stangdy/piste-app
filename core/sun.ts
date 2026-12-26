import type { Box } from './resort.ts'
import type { LatLon } from './types.ts'

/** Where the sun is in the sky. Degrees. */
export interface Sky {
  /** Clockwise from north. */
  azimuth: number
  /** Above the horizon. Below zero, it has set. */
  altitude: number
}

/** The mountain's height on a grid of evenly spaced latitudes and longitudes, the first row in the north. */
export interface HeightGrid {
  box: Box
  columns: number
  rows: number
  /** Metres above the sea, row by row. */
  heights: Float32Array
}

/** The height at a place, between the four points of the grid around it. Nothing where the grid doesn't reach or know. */
export function heightOn({ box: [south, west, north, east], columns, rows, heights }: HeightGrid, { lat, lon }: LatLon): number | undefined {
  const [x, y] = [((lon - west) / (east - west)) * (columns - 1), ((north - lat) / (north - south)) * (rows - 1)]
  if (!(x >= 0 && y >= 0 && x <= columns - 1 && y <= rows - 1)) return undefined
  const [left, top] = [Math.min(columns - 2, Math.floor(x)), Math.min(rows - 2, Math.floor(y))]
  const [across, down] = [x - left, y - top]
  const at = (row: number, column: number) => heights[row * columns + column]!
  const height = (at(top, left) * (1 - across) + at(top, left + 1) * across) * (1 - down) + (at(top + 1, left) * (1 - across) + at(top + 1, left + 1) * across) * down
  return Number.isNaN(height) ? undefined : height
}

const RAD = Math.PI / 180
const DAY = 86_400_000
/** Days from the Unix epoch to the start of the year 2000, as astronomers count them. */
const J2000 = 10_957.5
const TILT = 23.4397 * RAD
const METRES_PER_DEGREE = 111_320
/** Shadows longer than this make no difference to a day on the slopes. Metres. */
const FURTHEST = 20_000
/** The snow, not the ground under it, catches the sun, and the heights are not exact. Metres. */
const ABOVE = 2

/** The sun's place in the sky at this moment, seen from here. Good to a fraction of a degree. */
export function sunAt(time: number, { lat, lon }: LatLon): Sky {
  const days = time / DAY - J2000
  const anomaly = RAD * (357.5291 + 0.98560028 * days)
  const centre = RAD * (1.9148 * Math.sin(anomaly) + 0.02 * Math.sin(2 * anomaly) + 0.0003 * Math.sin(3 * anomaly))
  const longitude = anomaly + centre + RAD * 102.9372 + Math.PI
  const declination = Math.asin(Math.sin(TILT) * Math.sin(longitude))
  const ascension = Math.atan2(Math.sin(longitude) * Math.cos(TILT), Math.cos(longitude))
  const hour = RAD * (280.16 + 360.9856235 * days) + RAD * lon - ascension
  const φ = RAD * lat
  const altitude = Math.asin(Math.sin(φ) * Math.sin(declination) + Math.cos(φ) * Math.cos(declination) * Math.cos(hour))
  const fromSouth = Math.atan2(Math.sin(hour), Math.cos(hour) * Math.sin(φ) - Math.tan(declination) * Math.cos(φ))
  return { azimuth: (fromSouth / RAD + 180 + 360) % 360, altitude: altitude / RAD }
}

/** When the sun is above a flat horizon, in the 24 hours from `start`. Null if it never is. */
export function daylight(start: number, place: LatLon): { rise: number; set: number } | null {
  const STEP = 60_000
  let rise: number | null = null
  let set = 0
  for (let time = start; time <= start + DAY; time += STEP) {
    if (sunAt(time, place).altitude <= 0) continue
    rise ??= time
    set = time
  }
  return rise === null ? null : { rise, set }
}

/** The height of the ground here, between the grid's points. NaN outside the grid. */
export function heightAt({ box: [south, west, north, east], columns, rows, heights }: HeightGrid, { lat, lon }: LatLon): number {
  const x = ((lon - west) / (east - west)) * (columns - 1)
  const y = ((north - lat) / (north - south)) * (rows - 1)
  if (!(x >= 0 && y >= 0 && x <= columns - 1 && y <= rows - 1)) return NaN
  const [left, top] = [Math.min(Math.floor(x), columns - 2), Math.min(Math.floor(y), rows - 2)]
  const [across, down] = [x - left, y - top]
  const at = (i: number, j: number) => heights[(top + j) * columns + left + i]!
  return (at(0, 0) * (1 - across) + at(1, 0) * across) * (1 - down) + (at(0, 1) * (1 - across) + at(1, 1) * across) * down
}

const tallest = new WeakMap<HeightGrid, number>()
/** The highest point on the grid, worked out once. */
function highestOf(grid: HeightGrid): number {
  let top = tallest.get(grid)
  if (top === undefined) {
    top = -Infinity
    for (const height of grid.heights) if (height > top) top = height
    tallest.set(grid, top)
  }
  return top
}

/** Whether the sun reaches this spot, or a ridge or the slope itself stands in the way. Clouds aside. */
export function inSun(grid: HeightGrid, at: LatLon, sky: Sky): boolean {
  if (sky.altitude <= 0) return false
  const ground = heightAt(grid, at)
  if (Number.isNaN(ground)) return true
  const [south, west, north, east] = grid.box
  const across = Math.cos(at.lat * RAD)
  // The finest step the grid can tell apart.
  const cell = Math.min(((north - south) / (grid.rows - 1)) * METRES_PER_DEGREE, ((east - west) / (grid.columns - 1)) * METRES_PER_DEGREE * across)
  const [northward, eastward] = [Math.cos(sky.azimuth * RAD), Math.sin(sky.azimuth * RAD)]
  const climb = Math.tan(sky.altitude * RAD)
  const start = ground + ABOVE
  // Once the line to the sun is above the highest point anywhere, nothing further can stand in the way.
  const clear = (highestOf(grid) - start) / climb
  for (let along = cell; along < Math.min(FURTHEST, clear); along += Math.max(cell, along * 0.03)) {
    const height = heightAt(grid, { lat: at.lat + (along * northward) / METRES_PER_DEGREE, lon: at.lon + (along * eastward) / (METRES_PER_DEGREE * across) })
    if (Number.isNaN(height)) return true
    if (height > start + along * climb) return false
  }
  return true
}

/** Which parts of a box are in shade: one byte per cell, the first row in the north, 1 for shade. */
export function shadeOver([south, west, north, east]: Box, columns: number, rows: number, grid: HeightGrid, sky: Sky): Uint8Array {
  const out = new Uint8Array(columns * rows)
  for (let row = 0; row < rows; row++) {
    const lat = north - ((row + 0.5) / rows) * (north - south)
    for (let column = 0; column < columns; column++) {
      const lon = west + ((column + 0.5) / columns) * (east - west)
      out[row * columns + column] = inSun(grid, { lat, lon }, sky) ? 0 : 1
    }
  }
  return out
}

/** How much of a run is in the sun at each of these times, from 0 to 1. */
export function sunAlong(grid: HeightGrid, points: LatLon[], times: number[], place: LatLon): number[] {
  return times.map((time) => {
    const sky = sunAt(time, place)
    if (sky.altitude <= 0 || !points.length) return 0
    return points.filter((point) => inSun(grid, point, sky)).length / points.length
  })
}

/** Spells of the day when at least half of it is in the sun: the times given, paired up. */
export function sunnySpells(times: number[], shares: number[]): [from: number, to: number][] {
  const spells: [number, number][] = []
  times.forEach((time, i) => {
    if (shares[i]! < 0.5) return
    const last = spells.at(-1)
    if (last && last[1] === times[i - 1]) last[1] = time
    else spells.push([time, time])
  })
  return spells
}
