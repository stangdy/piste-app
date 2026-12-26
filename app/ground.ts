import type { Box, ResortPack } from '../core/resort.ts'
import type { HeightGrid } from '../core/sun.ts'
import type { Heights } from './resorts.ts'

/** The height tiles used: fine enough for ridges, few enough to read quickly. */
const LEVEL = 12
/** Ridges this far beyond the resort can still hide the sun, or stand behind the camera. Degrees. */
const AROUND = 0.09
const HORIZON = 45
const METRES_PER_DEGREE = 111_320

/** A grid of this many metres between points, over a box. */
export function cells([south, west, north, east]: Box, metres: number): [columns: number, rows: number] {
  const across = Math.cos(((south + north) / 2) * (Math.PI / 180))
  return [Math.ceil(((east - west) * METRES_PER_DEGREE * across) / metres), Math.ceil(((north - south) * METRES_PER_DEGREE) / metres)]
}

/** Reads the mountain's heights out of the height tiles, which are pictures with the height in their colours. */
async function readHeights(heights: Heights, box: Box): Promise<HeightGrid> {
  const tiles = new Map<string, Uint8ClampedArray>()
  await Promise.all(
    [...heights].filter(([key]) => key.startsWith(`${LEVEL}/`)).map(async ([key, url]) => {
      const picture = await createImageBitmap(await (await fetch(url)).blob())
      const canvas = new OffscreenCanvas(picture.width, picture.height)
      const context = canvas.getContext('2d', { willReadFrequently: true })!
      context.drawImage(picture, 0, 0)
      tiles.set(key, context.getImageData(0, 0, picture.width, picture.height).data)
    }),
  )
  const [columns, rows] = cells(box, HORIZON)
  const [south, west, north, east] = box
  const scale = 2 ** LEVEL * 256
  const values = new Float32Array(columns * rows)
  for (let row = 0; row < rows; row++) {
    const lat = north - (row / (rows - 1)) * (north - south)
    const φ = lat * (Math.PI / 180)
    const y = ((1 - Math.log(Math.tan(φ) + 1 / Math.cos(φ)) / Math.PI) / 2) * scale
    for (let column = 0; column < columns; column++) {
      const x = ((west + (column / (columns - 1)) * (east - west) + 180) / 360) * scale
      const tile = tiles.get(`${LEVEL}/${Math.floor(x / 256)}/${Math.floor(y / 256)}`)
      const i = (Math.floor(y % 256) * 256 + Math.floor(x % 256)) * 4
      values[row * columns + column] = tile ? tile[i]! * 256 + tile[i + 1]! + tile[i + 2]! / 256 - 32768 : NaN
    }
  }
  return { box, columns, rows, heights: values }
}

const known = new WeakMap<Heights, Promise<HeightGrid>>()

/** The mountains' shape in and around the resort, read once: roughly, but all of it, wherever the map is looking. */
export function shapeOf({ terrain: [south, west, north, east] }: ResortPack, heights: Heights): Promise<HeightGrid> {
  let shape = known.get(heights)
  if (!shape) known.set(heights, (shape = readHeights(heights, [south - AROUND, west - AROUND * 1.4, north + AROUND, east + AROUND * 1.4])))
  return shape
}
