// Draws the mountains beyond the ski area, for the 3D view: npm run far <resort id>, after heights and pack.
// In the same colours as terrain.ts draws the ski area, but from the height tiles alone, with nothing to fetch. So its
// forest is only a likeness: trees below the usual line, in patches, and not where any map says they are.
import { existsSync } from 'node:fs'
import { readFile, writeFile } from 'node:fs/promises'
import { farBox } from '../core/far.ts'
import type { ResortPack } from '../core/resort.ts'
import { decodePng } from './png.ts'
import { toWebp } from './webp.ts'

const SIDE = 2048
/** Height tiles, the most detailed that is there first. The very finest would be lost at this size. */
const LEVELS = [12, 11, 10]
/** Where the trees stop, and over how many metres they thin out. */
const TREE_LINE = 2080
const THINNING = 170
/** Cells over which it fades into the plain mountains beyond. */
const FADE = 260
const METRES_PER_DEGREE = 111_195

const id = process.argv[2]
if (!id) throw new Error('usage: npm run far <resort id>')
const dir = new URL(`../resorts/${id}/`, import.meta.url)
const pack: ResortPack = JSON.parse(await readFile(new URL('pack.json', dir), 'utf8'))
const [south, west, north, east] = farBox(pack.terrain)

const tiles = new Map<string, Uint8Array | null>()
async function pixel(z: number, x: number, y: number): Promise<number | null> {
  const key = `${z}/${x >> 8}/${y >> 8}`
  if (!tiles.has(key)) {
    const file = new URL(`heights/${key}.png`, dir)
    tiles.set(key, existsSync(file) ? decodePng(await readFile(file)).rgba : null)
  }
  const tile = tiles.get(key)
  if (!tile) return null
  const at = ((y & 255) * 256 + (x & 255)) * 4
  return tile[at]! * 256 + tile[at + 1]! + tile[at + 2]! / 256 - 32768
}
async function heightAt(lat: number, lon: number): Promise<number> {
  for (const z of LEVELS) {
    const scale = 256 * 2 ** z
    const x = ((lon + 180) / 360) * scale - 0.5
    const y = (0.5 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / (2 * Math.PI)) * scale - 0.5
    const [x0, y0] = [Math.floor(x), Math.floor(y)]
    const [u, v] = [x - x0, y - y0]
    const [a, b, c, d] = [await pixel(z, x0, y0), await pixel(z, x0 + 1, y0), await pixel(z, x0, y0 + 1), await pixel(z, x0 + 1, y0 + 1)]
    if (a !== null && b !== null && c !== null && d !== null) return (a * (1 - u) + b * u) * (1 - v) + (c * (1 - u) + d * u) * v
  }
  throw new Error(`no height at ${lat}, ${lon}`)
}

const ground = new Float32Array(SIDE * SIDE)
for (let y = 0; y < SIDE; y++) {
  for (let x = 0; x < SIDE; x++) ground[y * SIDE + x] = await heightAt(north - ((y + 0.5) / SIDE) * (north - south), west + ((x + 0.5) / SIDE) * (east - west))
}

const clamp = (value: number) => Math.max(0, Math.min(1, value))
const mix = (a: number[], b: number[], share: number) => a.map((v, i) => v + (b[i]! - v) * clamp(share))
/** Smooth patches that are the same every time, so that the file changes only when the heights do. From 0 to 1. */
const dot = (x: number, y: number) => {
  const wave = Math.sin(x * 127.1 + y * 311.7) * 43758.5453
  return wave - Math.floor(wave)
}
function patches(x: number, y: number): number {
  const [i, j] = [Math.floor(x), Math.floor(y)]
  const ease = (t: number) => t * t * (3 - 2 * t)
  const [u, v] = [ease(x - i), ease(y - j)]
  return (dot(i, j) * (1 - u) + dot(i + 1, j) * u) * (1 - v) + (dot(i, j + 1) * (1 - u) + dot(i + 1, j + 1) * u) * v
}

const SUN = [-0.55, 0.45, 0.7].map((v, _, all) => v / Math.hypot(...all)) as [number, number, number]
const [cellX, cellY] = [((east - west) * METRES_PER_DEGREE * Math.cos((((south + north) / 2) * Math.PI) / 180)) / SIDE, ((north - south) * METRES_PER_DEGREE) / SIDE]
const rgba = new Uint8Array(SIDE * SIDE * 4)
for (let y = 0; y < SIDE; y++) {
  for (let x = 0; x < SIDE; x++) {
    const at = (dx: number, dy: number) => ground[Math.max(0, Math.min(SIDE - 1, y + dy)) * SIDE + Math.max(0, Math.min(SIDE - 1, x + dx))]!
    const here = at(0, 0)
    const toEast = (at(1, 0) - at(-1, 0)) / (2 * cellX)
    const toNorth = (at(0, -1) - at(0, 1)) / (2 * cellY)
    const light = clamp((SUN[2] - toEast * SUN[0] - toNorth * SUN[1]) / Math.hypot(toEast, toNorth, 1))
    const steep = (Math.atan(Math.hypot(toEast, toNorth)) * 180) / Math.PI
    // Above nought in a hollow, below on a ridge. Metres.
    const hollow = (at(5, 0) + at(-5, 0) + at(0, 5) + at(0, -5)) / 4 - here
    let colour = mix([118, 152, 202], [255, 254, 250], (light - 0.15) / 0.8)
    colour = mix(colour, [140, 174, 217], hollow / 90)
    // Rock breaks through the snow in streaks and specks, most on steep ribs and least in the gullies between.
    const grain = 0.5 * patches(x / 1.7, y / 1.7) + 0.3 * patches(x / 4, y / 4) + 0.2 * patches(x / 13, y / 13)
    colour = mix(colour, mix([66, 70, 82], [158, 152, 146], light), ((steep - 35) / 13 - hollow / 45 + (grain - 0.56) * 4.2) * 0.8)
    const patch = 0.45 * patches(x / 24, y / 24) + 0.3 * patches(x / 7, y / 7) + 0.25 * patches(x / 2.2, y / 2.2)
    const wood = clamp((TREE_LINE + 320 * (patch - 0.5) - here) / THINNING) * clamp((patch - 0.24) * 5) * clamp((here - 700) / 250)
    colour = mix(colour, mix([44, 74, 70], [128, 158, 140], light), wood * 0.72)
    const edge = clamp(Math.min(x, y, SIDE - 1 - x, SIDE - 1 - y) / FADE)
    rgba.set([...colour.map(Math.round), Math.round(255 * edge)], (y * SIDE + x) * 4)
  }
}
const picture = await toWebp(SIDE, SIDE, rgba, 0.62)
await writeFile(new URL('far.webp', dir), picture)
console.log(`far.webp: ${Math.round(picture.length / 1024)} KB`)
