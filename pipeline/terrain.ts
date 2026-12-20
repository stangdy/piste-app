// Makes what the piste map stands on: a picture of the snowy ground, and the trees and buildings.
// Run: npm run terrain <resort id>, after pack and heights. Then pack again, to record the picture's position.
// Everything comes from IGN, the French mapping agency: laser-scanned heights, and its map of buildings.
import { readFile, writeFile } from 'node:fs/promises'
import { chromium } from '@playwright/test'
import { nearestOnPath } from '../core/geo.ts'
import type { Box, ResortPack } from '../core/resort.ts'
import { EIGHTH, FULL, packScenery, rectangleAround, shareOf, treeLine, treetops } from '../core/scenery.ts'
import type { LatLon } from '../core/types.ts'
import { decodePng, encodePng } from './png.ts'

const CELL = 2.5 // metres
const MARGIN = 1200 // metres of mountain around the lifts and runs
const METRES_PER_DEGREE = 111_195
/** Widest side the survey's server answers for in one go. */
const MOST_CELLS = 4000

/** Metres. Lower is undergrowth, and higher is a mast or a mistake. */
const LEAST_TREE = 4
const MOST_TREE = 45
/** Trees stand at least this many cells apart. */
const APART = 3
/** Runs are kept clear of trees this far from their middle, as mapped lines stray a little. Metres. */
const CLEAR = 10
/** Near a run, trees are no taller than this share of their distance from it, or they would hide it in 3D. */
const SHADOW = 0.36
/** For buildings the survey gives no height. Metres. */
const USUAL_HOUSE = 6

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
const size = (metres: number) => Math.min(MOST_CELLS, Math.round(metres / CELL))
const width = size((east - west) * perLon)
const height = size((north - south) * METRES_PER_DEGREE)

async function ask(url: string): Promise<Response> {
  for (let attempt = 1; ; attempt++) {
    const response = await fetch(url, { headers: { 'user-agent': 'resort-data-pipeline/1.0' }, signal: AbortSignal.timeout(180_000) }).catch(() => null)
    if (response?.ok) return response
    if (attempt === 4) throw new Error(`no answer from ${url}: ${response?.status}`)
    await new Promise((resolve) => setTimeout(resolve, attempt * 3000))
  }
}
/** One of the laser survey's grids: MNT is the bare ground, and MNH what stands on it. */
async function survey(layer: 'MNT' | 'MNH'): Promise<Float32Array> {
  const response = await ask(
    `https://data.geopf.fr/wms-r/wms?SERVICE=WMS&VERSION=1.3.0&REQUEST=GetMap&LAYERS=IGNF_LIDAR-HD_${layer}_ELEVATION.ELEVATIONGRIDCOVERAGE.LAMB93` +
      `&STYLES=&CRS=EPSG:4326&BBOX=${bounds.join(',')}&WIDTH=${width}&HEIGHT=${height}&FORMAT=image/x-bil;bits=32`,
  )
  const bytes = await response.arrayBuffer()
  if (bytes.byteLength !== width * height * 4) throw new Error(`${layer}: expected ${width * height} heights, got ${bytes.byteLength / 4}`)
  return new Float32Array(bytes)
}
async function buildings(): Promise<{ ring: LatLon[]; height: number }[]> {
  const PAGE = 1000
  const found: { ring: LatLon[]; height: number }[] = []
  for (let start = 0; ; start += PAGE) {
    const query = new URLSearchParams({
      SERVICE: 'WFS', VERSION: '2.0.0', REQUEST: 'GetFeature', TYPENAMES: 'BDTOPO_V3:batiment', OUTPUTFORMAT: 'application/json',
      BBOX: `${bounds.join(',')},urn:ogc:def:crs:EPSG::4326`, COUNT: String(PAGE), STARTINDEX: String(start), SORTBY: 'cleabs',
    })
    const { features } = (await (await ask(`https://data.geopf.fr/wfs/ows?${query}`)).json()) as {
      features: { geometry: { type: string; coordinates: number[][][][] | number[][][] }; properties: { hauteur: number | null } }[]
    }
    for (const { geometry, properties } of features) {
      const polygons = (geometry.type === 'MultiPolygon' ? geometry.coordinates : [geometry.coordinates]) as number[][][][]
      for (const [outline] of polygons) found.push({ ring: outline!.map(([lon, lat]) => ({ lat: lat!, lon: lon! })), height: properties.hauteur ?? USUAL_HOUSE })
    }
    if (features.length < PAGE) return found
  }
}

console.log(`${width} by ${height} cells...`)
const [ground, canopy, houses] = await Promise.all([survey('MNT'), survey('MNH'), buildings()])
if (ground.some((value) => !(value > -100 && value < 5000))) throw new Error('the survey has gaps here')

const column = (lon: number) => ((lon - west) / (east - west)) * width
const row = (lat: number) => ((north - lat) / (north - south)) * height
const placeOf = (i: number): LatLon => ({ lat: north - (((i / width) | 0) + 0.5) / height * (north - south), lon: west + ((i % width) + 0.5) / width * (east - west) })

// Roofs are as tall as trees, so they come out first.
const inside = houses.filter(({ ring }) => ring.every((p) => column(p.lon) > 2 && column(p.lon) < width - 2 && row(p.lat) > 2 && row(p.lat) < height - 2))
for (const { ring } of inside) {
  const [xs, ys] = [ring.map((p) => column(p.lon)), ring.map((p) => row(p.lat))]
  for (let y = Math.floor(Math.min(...ys)) - 1; y <= Math.max(...ys) + 1; y++) {
    for (let x = Math.floor(Math.min(...xs)) - 1; x <= Math.max(...xs) + 1; x++) canopy[y * width + x] = 0
  }
}

// What stands on the ground has to meet it as the 3D view draws it, so its heights come from those tiles.
const LEVEL = 13
const tiles = new Map<string, Uint8Array>()
const mapPixel = async (x: number, y: number) => {
  const key = `${LEVEL}/${x >> 8}/${y >> 8}`
  if (!tiles.has(key)) tiles.set(key, decodePng(await readFile(new URL(`heights/${key}.png`, dir))).rgba)
  const at = ((y & 255) * 256 + (x & 255)) * 4
  const [r, g, b] = tiles.get(key)!.subarray(at, at + 3) as unknown as [number, number, number]
  return r * 256 + g + b / 256 - 32768
}
async function groundAt({ lat, lon }: LatLon): Promise<number> {
  const scale = 256 * 2 ** LEVEL
  const x = ((lon + 180) / 360) * scale - 0.5
  const y = (0.5 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / (2 * Math.PI)) * scale - 0.5
  const [x0, y0] = [Math.floor(x), Math.floor(y)]
  const [u, v] = [x - x0, y - y0]
  const [a, b, c, d] = [await mapPixel(x0, y0), await mapPixel(x0 + 1, y0), await mapPixel(x0, y0 + 1), await mapPixel(x0 + 1, y0 + 1)]
  return (a * (1 - u) + b * u) * (1 - v) + (c * (1 - u) + d * u) * v
}

const runs = pack.graph.edges.filter((edge) => edge.kind === 'run').map((edge) => ({
  path: edge.path,
  south: Math.min(...edge.path.map((p) => p.lat)) - 0.0007, north: Math.max(...edge.path.map((p) => p.lat)) + 0.0007,
  west: Math.min(...edge.path.map((p) => p.lon)) - 0.001, east: Math.max(...edge.path.map((p) => p.lon)) + 0.001,
}))
/** Metres to the nearest run, if any is near enough to matter. */
const fromRun = (p: LatLon) =>
  Math.min(...runs.filter((run) => p.lat > run.south && p.lat < run.north && p.lon > run.west && p.lon < run.east).map((run) => nearestOnPath(p, run.path)!.distance))

/** The map draws them a square at a time, and skips those out of sight. */
const SQUARES = 16
/** Always the same shuffle, so that the file changes only when the data does. */
let seed = 1
const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647
const candidates = treetops({ width, height, values: canopy }, APART, LEAST_TREE, MOST_TREE)
  .map((i) => {
    const at = placeOf(i)
    const away = fromRun(at)
    return { at, away, tall: Math.min(canopy[i]!, away * SHADOW) }
  })
  .filter(({ away }) => away > CLEAR)
const bases: number[] = []
for (const { at } of candidates) bases.push(await groundAt(at))
const line = treeLine(bases)
const trees = candidates
  .map((tree, i) => ({ ...tree, ground: bases[i]! }))
  .filter((tree) => tree.ground < line)
  .map((tree) => {
    const [x, y] = shareOf(tree.at, bounds)
    return { ...tree, x, y, square: Math.floor(y * SQUARES) * SQUARES + Math.floor(x * SQUARES), order: random() }
  })
  // Shuffled within each square, so that any first part of it is an even thinning.
  .sort((a, b) => a.square - b.square || a.order - b.order)

const whole = (values: number[]) => Uint16Array.from(values.map((value) => Math.max(0, Math.min(FULL, Math.round(value)))))
const rows = []
for (const { ring, height: tall } of inside) {
  const { centre, turn, long, wide } = rectangleAround(ring)
  if (wide < 2) continue
  const under: number[] = []
  for (const corner of ring) under.push(await groundAt(corner))
  const [x, y] = shareOf(centre, bounds)
  rows.push({ x: x * FULL, y: y * FULL, turn: (turn / 180) * FULL, long: long * 10, wide: wide * 10, low: Math.min(...under) * EIGHTH, high: Math.max(...under) * EIGHTH, height: tall * 10 })
}
const file = packScenery({
  trees: {
    x: whole(trees.map(({ x }) => x * FULL)), y: whole(trees.map(({ y }) => y * FULL)), ground: whole(trees.map(({ ground }) => ground * EIGHTH)),
    height: Uint8Array.from(trees.map(({ tall }) => Math.round(tall * 5))),
  },
  houses: {
    x: whole(rows.map((r) => r.x)), y: whole(rows.map((r) => r.y)), turn: whole(rows.map((r) => r.turn)), long: whole(rows.map((r) => r.long)),
    wide: whole(rows.map((r) => r.wide)), low: whole(rows.map((r) => r.low)), high: whole(rows.map((r) => r.high)), height: whole(rows.map((r) => r.height)),
  },
})
await writeFile(new URL('scenery.bin', dir), file)
console.log(`scenery.bin: ${trees.length} trees up to ${line} m, ${rows.length} buildings, ${Math.round(file.length / 1024)} KB`)

/** The average of everything within this many cells. */
function blur(values: Float32Array, reach: number): Float32Array {
  const once = (from: Float32Array, across: boolean) => {
    const to = new Float32Array(from.length)
    const [lines, length, step, next] = across ? [height, width, 1, width] : [width, height, width, 1]
    for (let line = 0; line < lines; line++) {
      const at = (i: number) => from[line * next + Math.max(0, Math.min(length - 1, i)) * step]!
      let sum = 0
      for (let i = -reach; i <= reach; i++) sum += at(i)
      for (let i = 0; i < length; i++) {
        to[line * next + i * step] = sum / (2 * reach + 1)
        sum += at(i + reach + 1) - at(i - reach)
      }
    }
    return to
  }
  return once(once(values, true), false)
}
const clamp = (value: number) => Math.max(0, Math.min(1, value))
const mix = (a: number[], b: number[], share: number) => a.map((v, i) => v + (b[i]! - v) * clamp(share))
const SUNLIT = [255, 254, 250]
const SHADE = [118, 152, 202]
const HOLLOW = [140, 174, 217]
const ROCK = { dark: [66, 70, 82], lit: [158, 152, 146] }
const FOREST = { dark: [44, 74, 70], lit: [128, 158, 140] }
/** Low sun from the north-west, as on most printed maps. East, north, up. */
const SUN = [-0.55, 0.45, 0.7].map((v, _, all) => v / Math.hypot(...all)) as [number, number, number]
/** Rock shows through where snow can't lie. Degrees. */
const BARE = 41
/** The picture fades out towards its edges, into the plainer mountains beyond. Cells. */
const FADE = 110

const wood = blur(canopy.map((tall, i) => (tall > 3 && ground[i]! < line ? 1 : 0)), 3)
const around = blur(ground, 25)
const [cellX, cellY] = [((east - west) * perLon) / width, ((north - south) * METRES_PER_DEGREE) / height]
const rgba = new Uint8Array(width * height * 4)
for (let y = 0; y < height; y++) {
  for (let x = 0; x < width; x++) {
    const i = y * width + x
    const at = (dx: number, dy: number) => ground[Math.max(0, Math.min(height - 1, y + dy)) * width + Math.max(0, Math.min(width - 1, x + dx))]!
    const toEast = (at(1, 0) - at(-1, 0)) / (2 * cellX)
    const toNorth = (at(0, -1) - at(0, 1)) / (2 * cellY)
    const light = clamp((SUN[2] - toEast * SUN[0] - toNorth * SUN[1]) / Math.hypot(toEast, toNorth, 1))
    const steep = (Math.atan(Math.hypot(toEast, toNorth)) * 180) / Math.PI
    let colour = mix(SHADE, SUNLIT, (light - 0.15) / 0.8)
    colour = mix(colour, HOLLOW, (around[i]! - ground[i]!) / 60)
    colour = mix(colour, mix(ROCK.dark, ROCK.lit, light), (steep - BARE) / 12)
    colour = mix(colour, mix(FOREST.dark, FOREST.lit, light), wood[i]! * 0.75)
    const edge = clamp(Math.min(x, y, width - 1 - x, height - 1 - y) / FADE)
    rgba.set([...colour.map(Math.round), Math.round(255 * edge)], i * 4)
  }
}
// Chrome is here already for the tests, and it can write WebP, which is a tenth of the size.
const browser = await chromium.launch()
const page = await browser.newPage()
await page.route('https://picture.invalid/', (route) => route.fulfill({ contentType: 'image/png', headers: { 'access-control-allow-origin': '*' }, body: encodePng(width, height, rgba) }))
const base64 = await page.evaluate(async () => {
  const picture = await createImageBitmap(await (await fetch('https://picture.invalid/')).blob())
  const canvas = new OffscreenCanvas(picture.width, picture.height)
  canvas.getContext('2d')!.drawImage(picture, 0, 0)
  const bytes = new Uint8Array(await (await canvas.convertToBlob({ type: 'image/webp', quality: 0.8 })).arrayBuffer())
  let text = ''
  for (let i = 0; i < bytes.length; i += 8192) text += String.fromCharCode(...bytes.subarray(i, i + 8192))
  return btoa(text)
})
await browser.close()
const picture = Buffer.from(base64, 'base64')
await writeFile(new URL('terrain.webp', dir), picture)
await writeFile(new URL('terrain.json', dir), JSON.stringify({ bounds }) + '\n')
console.log(`terrain.webp: ${Math.round(picture.length / 1024)} KB`)
