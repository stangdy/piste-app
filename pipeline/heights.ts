// Makes the height tiles for the 3D view: npm run heights <resort id>
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import type { Box, ResortPack } from '../core/resort.ts'
import { tilesCovering, type Tile } from '../core/tiles.ts'
import { encodePng } from './png.ts'

const SIZE = 256
/** Half the width of the world in web map metres. */
const HALF = 20037508.342789244
/** Full detail this far around the resort, and distant mountains beyond it. Degrees, then map levels. */
const NEAR = { margin: 0.1, levels: [11, 13] } as const
const FAR = { margin: 0.7, levels: [8, 10] } as const
/** Detailed, but France only; then a coarser one that covers the neighbours too. */
const SOURCES = ['ELEVATION.ELEVATIONGRIDCOVERAGE.HIGHRES', 'ELEVATION.ELEVATIONGRIDCOVERAGE']

const id = process.argv[2]
if (!id) throw new Error('usage: npm run heights <resort id>')
const out = new URL(`../resorts/${id}/heights`, import.meta.url).pathname.replaceAll('%20', ' ')
const pack: ResortPack = JSON.parse(await readFile(new URL(`../resorts/${id}/pack.json`, import.meta.url), 'utf8'))
const [south, west, north, east] = pack.bbox
const around = (margin: number): Box => [south - margin, west - margin, north + margin, east + margin]

async function download(layer: string, { z, x, y }: Tile): Promise<Float32Array> {
  const side = (2 * HALF) / 2 ** z
  const [left, top] = [x * side - HALF, HALF - y * side]
  const url = `https://data.geopf.fr/wms-r?SERVICE=WMS&VERSION=1.3.0&REQUEST=GetMap&LAYERS=${layer}&STYLES=&CRS=EPSG:3857&BBOX=${left},${top - side},${left + side},${top}&WIDTH=${SIZE}&HEIGHT=${SIZE}&FORMAT=image/x-bil;bits=32`
  for (let attempt = 1; ; attempt++) {
    const response = await fetch(url, { signal: AbortSignal.timeout(90_000) }).catch(() => null)
    const bytes = response?.ok ? await response.arrayBuffer() : null
    if (bytes?.byteLength === SIZE * SIZE * 4) return new Float32Array(bytes)
    if (attempt === 4) throw new Error(`no heights for ${z}/${x}/${y} from ${layer}`)
    await new Promise((resolve) => setTimeout(resolve, attempt * 3000))
  }
}

/** For whole rows abroad with no heights at all. Metres. */
const TYPICAL = 1500
const missing = (height: number) => !(height > -1000 && height < 9000)
let bytes = 0
let gaps = 0
const tiles = [FAR, NEAR].flatMap(({ margin, levels }) => tilesCovering(around(margin), levels[0], levels[1]))
const queue = [...tiles]
await Promise.all(
  Array.from({ length: 4 }, async () => {
    for (let tile = queue.shift(); tile; tile = queue.shift()) {
      const heights = await download(SOURCES[0]!, tile)
      if (heights.some(missing)) {
        const coarse = await download(SOURCES[1]!, tile)
        heights.forEach((height, i) => {
          if (missing(height)) heights[i] = coarse[i]!
        })
      }
      // Far abroad there is nothing. Carry on the last known height along the row, so that no false cliffs appear.
      for (const order of [1, -1]) {
        for (let i = order > 0 ? 1 : heights.length - 2; i >= 0 && i < heights.length; i += order) {
          const sameRow = Math.floor(i / SIZE) === Math.floor((i - order) / SIZE)
          if (sameRow && missing(heights[i]!)) heights[i] = heights[i - order]!
        }
      }
      const rgba = new Uint8Array(SIZE * SIZE * 4)
      heights.forEach((height, i) => {
        if (missing(height)) gaps++
        // "Terrarium" heights, to the nearest half metre so that they compress well.
        const value = Math.round(((missing(height) ? TYPICAL : height) + 32768) * 2) / 2
        rgba.set([value >> 8, value & 255, (value % 1) * 256, 255], i * 4)
      })
      const png = encodePng(SIZE, SIZE, rgba)
      bytes += png.length
      await mkdir(`${out}/${tile.z}/${tile.x}`, { recursive: true })
      await writeFile(`${out}/${tile.z}/${tile.x}/${tile.y}.png`, png)
    }
  }),
)
console.log(`${tiles.length} tiles, ${(bytes / 1e6).toFixed(1)} MB, ${gaps} points with no height`)
