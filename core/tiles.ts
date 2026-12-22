import type { Box } from './resort.ts'

export interface Tile {
  z: number
  x: number
  y: number
}

const RAD = Math.PI / 180
const column = (lon: number, z: number) => Math.floor(((lon + 180) / 360) * 2 ** z)
const row = (lat: number, z: number) =>
  Math.floor(((1 - Math.asinh(Math.tan(lat * RAD)) / Math.PI) / 2) * 2 ** z)

/** Every standard web map tile that touches a box, from one zoom level to another. */
export function tilesCovering([south, west, north, east]: Box, minZoom: number, maxZoom: number): Tile[] {
  const tiles: Tile[] = []
  for (let z = minZoom; z <= maxZoom; z++) {
    for (let x = column(west, z); x <= column(east, z); x++) {
      for (let y = row(north, z); y <= row(south, z); y++) tiles.push({ z, x, y })
    }
  }
  return tiles
}

/** The box these tiles cover between them, a hair inside their edges so that it touches no others. */
export function coveredBy(tiles: readonly Tile[]): Box {
  const HAIR = 1e-6
  const lon = (x: number, z: number) => (x / 2 ** z) * 360 - 180
  const lat = (y: number, z: number) => Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / 2 ** z))) / RAD
  return [
    Math.min(...tiles.map(({ z, y }) => lat(y + 1, z))) + HAIR,
    Math.min(...tiles.map(({ z, x }) => lon(x, z))) + HAIR,
    Math.max(...tiles.map(({ z, y }) => lat(y, z))) - HAIR,
    Math.max(...tiles.map(({ z, x }) => lon(x + 1, z))) - HAIR,
  ]
}

/** Fills in an address with {z}, {x} and {y}, exactly as the map does. */
export const tileUrl = (template: string, { z, x, y }: Tile): string =>
  template.replace('{z}', String(z)).replace('{x}', String(x)).replace('{y}', String(y))

/**
 * A short file name for a stored tile, the same every time for the same address.
 * Two 32-bit hashes, so that thousands of tiles are very unlikely to share one.
 */
export function tileFileName(url: string): string {
  let a = 0x811c9dc5
  let b = 0x01000193 ^ url.length
  for (let i = 0; i < url.length; i++) {
    const code = url.charCodeAt(i)
    a = Math.imul(a ^ code, 0x01000193)
    b = Math.imul(b ^ code, 0x5bd1e995)
    b ^= b >>> 15
  }
  const hex = (n: number) => (n >>> 0).toString(16).padStart(8, '0')
  return `${hex(a)}${hex(b)}.tile`
}
