// Makes the height tiles for the 3D view: npm run heights <resort id>
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import type { Box, ResortPack } from '../core/resort.ts'
import { tilesCovering, type Tile } from '../core/tiles.ts'
import { encodePng } from './png.ts'

const SIZE = 256
/** Each tile is fetched with this much more all round, so that smoothing reads its neighbours' ground and no seams show. Pixels. */
const MARGIN = 6
const WIDE = SIZE + 2 * MARGIN
/**
 * The service enlarges coarser heights by repeating rows and columns, which a tilted map shows as
 * terraces down every slope. A gentle blur, about a pixel wide, rounds them off. Pixels.
 */
const SOFTEN = 1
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
  const extra = (side * MARGIN) / SIZE
  const [left, top] = [x * side - HALF - extra, HALF - y * side + extra]
  const across = side + 2 * extra
  const url = `https://data.geopf.fr/wms-r?SERVICE=WMS&VERSION=1.3.0&REQUEST=GetMap&LAYERS=${layer}&STYLES=&CRS=EPSG:3857&BBOX=${left},${top - across},${left + across},${top}&WIDTH=${WIDE}&HEIGHT=${WIDE}&FORMAT=image/x-bil;bits=32`
  for (let attempt = 1; ; attempt++) {
    const response = await fetch(url, { signal: AbortSignal.timeout(90_000) }).catch(() => null)
    const bytes = response?.ok ? await response.arrayBuffer() : null
    if (bytes?.byteLength === WIDE * WIDE * 4) return new Float32Array(bytes)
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
          const sameRow = Math.floor(i / WIDE) === Math.floor((i - order) / WIDE)
          if (sameRow && missing(heights[i]!)) heights[i] = heights[i - order]!
        }
      }
      for (let i = 0; i < heights.length; i++) if (missing(heights[i]!)) gaps++
      const smooth = soften(heights.map((height) => (missing(height) ? TYPICAL : height)))
      const rgba = new Uint8Array(SIZE * SIZE * 4)
      const inner = Float32Array.from({ length: SIZE * SIZE }, (_, i) => smooth[(Math.floor(i / SIZE) + MARGIN) * WIDE + (i % SIZE) + MARGIN]!)
      inner.forEach((height, i) => {
        // "Terrarium" heights, to the nearest half metre so that they compress well.
        const value = Math.round((height + 32768) * 2) / 2
        rgba.set([value >> 8, value & 255, (value % 1) * 256, 255], i * 4)
      })
      const png = encodePng(SIZE, SIZE, rgba)
      bytes += png.length
      await mkdir(`${out}/${tile.z}/${tile.x}`, { recursive: true })
      await writeFile(`${out}/${tile.z}/${tile.x}/${tile.y}.png`, png)
    }
  }),
)
/** A Gaussian blur across, then down, over the whole fetched square. */
function soften(heights: Float32Array): Float32Array {
  const reach = Math.ceil(SOFTEN * 3)
  const weights = Array.from({ length: 2 * reach + 1 }, (_, k) => Math.exp(-((k - reach) ** 2) / (2 * SOFTEN ** 2)))
  const total = weights.reduce((a, b) => a + b, 0)
  const pass = (from: Float32Array, step: (i: number, k: number) => number) =>
    from.map((_, i) => weights.reduce((sum, weight, k) => sum + weight * from[step(i, k - reach)]!, 0) / total)
  const clamp = (value: number) => Math.min(WIDE - 1, Math.max(0, value))
  const across = pass(heights, (i, k) => Math.floor(i / WIDE) * WIDE + clamp((i % WIDE) + k))
  return pass(across, (i, k) => clamp(Math.floor(i / WIDE) + k) * WIDE + (i % WIDE))
}
console.log(`${tiles.length} tiles, ${(bytes / 1e6).toFixed(1)} MB, ${gaps} points with no height`)
