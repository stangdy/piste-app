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

/** Fills in an address with {z}, {x} and {y}, exactly as the map does. */
export const tileUrl = (template: string, { z, x, y }: Tile): string =>
  template.replace('{z}', String(z)).replace('{x}', String(x)).replace('{y}', String(y))
