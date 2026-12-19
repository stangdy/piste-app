// Draws a resort's shaded mountain background: node pipeline/terrain.ts <resort id>
// Run it after pipeline/build.ts, then build again so the pack records the image's position.
import { readFile, writeFile } from 'node:fs/promises'
import type { Box, ResortPack } from '../core/resort.ts'
import type { LatLon } from '../core/types.ts'
import { ignHeights } from './ign.ts'
import { encodePng } from './png.ts'

const CELL = 15 // metres
const MARGIN = 1200 // metres of mountain around the lifts and runs
const METRES_PER_DEGREE = 111_195

const id = process.argv[2]
if (!id) throw new Error('usage: node pipeline/terrain.ts <resort id>')
const dir = new URL(`../resorts/${id}/`, import.meta.url)
const pack: ResortPack = JSON.parse(await readFile(new URL('pack.json', dir), 'utf8'))

const points = pack.graph.edges.flatMap((edge) => edge.path)
const lats = points.map((p) => p.lat)
const lons = points.map((p) => p.lon)
const perLon = METRES_PER_DEGREE * Math.cos(((Math.min(...lats) + Math.max(...lats)) / 2) * (Math.PI / 180))
const round = (n: number) => Math.round(n * 1e5) / 1e5
const bounds: Box = [
  round(Math.min(...lats) - MARGIN / METRES_PER_DEGREE),
  round(Math.min(...lons) - MARGIN / perLon),
  round(Math.max(...lats) + MARGIN / METRES_PER_DEGREE),
  round(Math.max(...lons) + MARGIN / perLon),
]
const [south, west, north, east] = bounds
const width = Math.round(((east - west) * perLon) / CELL)
const height = Math.round(((north - south) * METRES_PER_DEGREE) / CELL)

const grid: LatLon[] = []
for (let y = 0; y < height; y++) {
  for (let x = 0; x < width; x++) {
    grid.push({ lat: north - ((y + 0.5) / height) * (north - south), lon: west + ((x + 0.5) / width) * (east - west) })
  }
}
console.log(`${width} by ${height} heights...`)
const heights = await ignHeights(grid)
const low = heights.reduce((a, b) => Math.min(a, b))
const high = heights.reduce((a, b) => Math.max(a, b))

const mix = (a: number[], b: number[], t: number) => a.map((v, i) => v + (b[i]! - v) * t)
const VALLEY = [190, 212, 190]
const SNOW = [222, 234, 246]
const SHADOW = [70, 98, 140]

const at = (x: number, y: number) =>
  heights[Math.min(height - 1, Math.max(0, y)) * width + Math.min(width - 1, Math.max(0, x))]!
const rgba = new Uint8Array(width * height * 4)
for (let y = 0; y < height; y++) {
  for (let x = 0; x < width; x++) {
    const dx = (at(x + 1, y) - at(x - 1, y)) / (2 * CELL)
    const dy = (at(x, y + 1) - at(x, y - 1)) / (2 * CELL)
    // Light from the north-west at 45 degrees, as on most printed maps.
    const light = (1 + (dx + dy) * 0.7071) / Math.sqrt(2 * (dx * dx + dy * dy + 1))
    const ground = mix(VALLEY, SNOW, Math.min(1, Math.max(0, (at(x, y) - low) / (0.55 * (high - low)))))
    const shade = Math.min(0.85, Math.max(0, (1 - light) * 1.4))
    const edge = Math.min(x, y, width - 1 - x, height - 1 - y) / 25
    rgba.set([...mix(ground, SHADOW, shade).map(Math.round), Math.round(255 * Math.min(1, edge))], (y * width + x) * 4)
  }
}
const png = encodePng(width, height, rgba)
await writeFile(new URL('terrain.png', dir), png)
await writeFile(new URL('terrain.json', dir), JSON.stringify({ bounds }) + '\n')
console.log(`terrain.png: ${Math.round(png.length / 1024)} KB, ${Math.round(low)} to ${Math.round(high)} m`)
