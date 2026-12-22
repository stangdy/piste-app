import { distance } from './geo.ts'
import type { Box } from './resort.ts'
import type { LatLon } from './types.ts'

/**
 * A resort's trees and buildings, in columns of whole numbers so that the file is small and
 * goes almost straight to the graphics chip. Places are a share of the box, east and south
 * from its north-west corner, as the web's maps stretch them.
 */
export interface Scenery {
  trees: {
    x: Uint16Array
    y: Uint16Array
    /** Height of the ground above the sea. Eighths of a metre. */
    ground: Uint16Array
    /** Fifths of a metre. */
    height: Uint8Array
  }
  houses: {
    x: Uint16Array
    y: Uint16Array
    /** The way the ridge of the roof points: a share of half a turn, clockwise from east. */
    turn: Uint16Array
    /** Along the ridge and across it. Tenths of a metre. */
    long: Uint16Array
    wide: Uint16Array
    /** The lowest and highest ground it stands on. Eighths of a metre. */
    low: Uint16Array
    high: Uint16Array
    /** From the highest ground to the ridge. Tenths of a metre. */
    height: Uint16Array
  }
}

export const FULL = 65535
export const EIGHTH = 8
const MARK = 0x314e4353 // "SCN1"
const TREE_COLUMNS = ['x', 'y', 'ground'] as const
const HOUSE_COLUMNS = ['x', 'y', 'turn', 'long', 'wide', 'low', 'high', 'height'] as const

/** One file: a mark, how many of each, then the columns one after another. */
export function packScenery({ trees, houses }: Scenery): Uint8Array {
  const counts = [trees.x.length, houses.x.length] as const
  const bytes = new Uint8Array(12 + counts[0] * 7 + counts[1] * 16)
  const view = new DataView(bytes.buffer)
  ;[MARK, ...counts].forEach((value, i) => view.setUint32(i * 4, value, true))
  let at = 12
  for (const column of [...TREE_COLUMNS.map((name) => trees[name]), ...HOUSE_COLUMNS.map((name) => houses[name])]) {
    for (const value of column) {
      view.setUint16(at, value, true)
      at += 2
    }
  }
  bytes.set(trees.height, at)
  return bytes
}

export function unpackScenery(file: ArrayBuffer): Scenery {
  const view = new DataView(file)
  if (file.byteLength < 12 || view.getUint32(0, true) !== MARK) throw new Error('Not a scenery file')
  const [treeCount, houseCount] = [view.getUint32(4, true), view.getUint32(8, true)]
  let at = 12
  const column = (count: number) => {
    const values = new Uint16Array(count)
    for (let i = 0; i < count; i++, at += 2) values[i] = view.getUint16(at, true)
    return values
  }
  const columns = <K extends string>(names: readonly K[], count: number) =>
    Object.fromEntries(names.map((name) => [name, column(count)])) as Record<K, Uint16Array>
  const trees = columns(TREE_COLUMNS, treeCount)
  const houses = columns(HOUSE_COLUMNS, houseCount)
  return { trees: { ...trees, height: new Uint8Array(file.slice(at, at + treeCount)) }, houses }
}

const stretched = (lat: number) => Math.asinh(Math.tan((lat * Math.PI) / 180))

/** Where a place is in a box, as a share of the way east and south. */
export function shareOf({ lat, lon }: LatLon, [south, west, north, east]: Box): [x: number, y: number] {
  return [(lon - west) / (east - west), (stretched(north) - stretched(lat)) / (stretched(north) - stretched(south))]
}

/** A grid of heights above the ground, row by row. */
export interface Canopy {
  width: number
  height: number
  values: Float32Array
}

/**
 * The tops of trees: every spot that is higher than all others within `near` cells.
 * Returns their places in the grid.
 */
export function treetops({ width, height, values }: Canopy, near: number, least: number, most: number): number[] {
  const tops: number[] = []
  for (let y = near; y < height - near; y++) {
    for (let x = near; x < width - near; x++) {
      const i = y * width + x
      const here = values[i]!
      if (here < least || here > most) continue
      let top = true
      for (let dy = -near; dy <= near && top; dy++) {
        for (let dx = -near; dx <= near; dx++) {
          const other = values[i + dy * width + dx]!
          // Of two the same height, the first one counts.
          if (other > here || (other === here && (dy < 0 || (dy === 0 && dx < 0)))) {
            top = false
            break
          }
        }
      }
      if (top) tops.push(i)
    }
  }
  return tops
}

/** Metres. */
const BAND = 100
/** A band with fewer than this share of the most wooded one has no real trees. */
const FEW = 0.1

/**
 * Where trees stop growing, from the ground each supposed tree stands on. Higher up, a survey
 * still finds a thin scatter of boulders and cliff edges that look like trees to it.
 */
export function treeLine(ground: readonly number[]): number {
  const bands = new Map<number, number>()
  for (const height of ground) bands.set(Math.floor(height / BAND), (bands.get(Math.floor(height / BAND)) ?? 0) + 1)
  const most = Math.max(0, ...bands.values())
  const wooded = [...bands].filter(([, count]) => count >= most * FEW).map(([band]) => band)
  return (Math.max(...wooded) + 1) * BAND
}

export interface Rectangle {
  centre: LatLon
  /** Clockwise from east, in degrees from 0 up to 180. */
  turn: number
  /** Metres: the longer side, and the shorter one. */
  long: number
  wide: number
}

/** The smallest rectangle around a building. One of its sides always lies along a wall. */
export function rectangleAround(ring: readonly LatLon[]): Rectangle {
  const first = ring[0]!
  const perLat = distance(first, { lat: first.lat + 0.001, lon: first.lon }) / 0.001
  const perLon = distance(first, { lat: first.lat, lon: first.lon + 0.001 }) / 0.001
  // East and south, so that turning from one to the other is clockwise.
  const points = ring.map((p) => [(p.lon - first.lon) * perLon, (first.lat - p.lat) * perLat] as const)
  let best: { area: number; angle: number; u: [number, number]; v: [number, number] } | null = null
  points.forEach(([ax, ay], i) => {
    const [bx, by] = points[(i + 1) % points.length]!
    if (ax === bx && ay === by) return
    const angle = Math.atan2(by - ay, bx - ax)
    const [cos, sin] = [Math.cos(angle), Math.sin(angle)]
    const along = points.map(([x, y]) => x * cos + y * sin)
    const across = points.map(([x, y]) => y * cos - x * sin)
    const u: [number, number] = [Math.min(...along), Math.max(...along)]
    const v: [number, number] = [Math.min(...across), Math.max(...across)]
    const area = (u[1] - u[0]) * (v[1] - v[0])
    if (!best || area < best.area - 1e-9) best = { area, angle, u, v }
  })
  if (!best) return { centre: first, turn: 0, long: 0, wide: 0 }
  const { angle, u, v } = best as { angle: number; u: [number, number]; v: [number, number] }
  const [mu, mv] = [(u[0] + u[1]) / 2, (v[0] + v[1]) / 2]
  const [x, y] = [mu * Math.cos(angle) - mv * Math.sin(angle), mu * Math.sin(angle) + mv * Math.cos(angle)]
  const [a, b] = [u[1] - u[0], v[1] - v[0]]
  const degrees = (angle * 180) / Math.PI + (a >= b ? 0 : 90)
  return {
    centre: { lat: first.lat - y / perLat, lon: first.lon + x / perLon },
    turn: ((degrees % 180) + 180) % 180,
    long: Math.max(a, b),
    wide: Math.min(a, b),
  }
}

/**
 * The trees standing within `within` metres of any of the paths, by their place in the columns.
 * Cleared while a route is shown, so that none hides it on a tilted map.
 */
export function treesAlong(trees: Pick<Scenery['trees'], 'x' | 'y'>, box: Box, paths: LatLon[][], within: number): number[] {
  const [south, west, north, east] = box
  const wide = distance({ lat: (south + north) / 2, lon: west }, { lat: (south + north) / 2, lon: east })
  const tall = distance({ lat: north, lon: west }, { lat: south, lon: west })
  // Pieces of path, in metres east and south of the north-west corner, filed in squares a little bigger than `within`.
  const cell = Math.max(within, 1) * 2
  const squares = new Map<number, [number, number, number, number][]>()
  const key = (column: number, row: number) => row * 100_000 + column
  for (const path of paths) {
    const points = path.map((p) => {
      const [x, y] = shareOf(p, box)
      return [x * wide, y * tall] as const
    })
    for (let i = 0; i + 1 < points.length; i++) {
      const [[ax, ay], [bx, by]] = [points[i]!, points[i + 1]!]
      const piece: [number, number, number, number] = [ax, ay, bx, by]
      for (let column = Math.floor((Math.min(ax, bx) - within) / cell); column <= Math.floor((Math.max(ax, bx) + within) / cell); column++) {
        for (let row = Math.floor((Math.min(ay, by) - within) / cell); row <= Math.floor((Math.max(ay, by) + within) / cell); row++) {
          const list = squares.get(key(column, row))
          if (list) list.push(piece)
          else squares.set(key(column, row), [piece])
        }
      }
    }
  }
  const found: number[] = []
  if (squares.size === 0) return found
  for (let i = 0; i < trees.x.length; i++) {
    const [x, y] = [(trees.x[i]! / FULL) * wide, (trees.y[i]! / FULL) * tall]
    const pieces = squares.get(key(Math.floor(x / cell), Math.floor(y / cell)))
    if (pieces?.some((piece) => fromPiece(x, y, piece) <= within)) found.push(i)
  }
  return found
}

/** How far a point is from a straight piece of path. */
function fromPiece(x: number, y: number, [ax, ay, bx, by]: [number, number, number, number]): number {
  const [dx, dy] = [bx - ax, by - ay]
  const long = dx * dx + dy * dy
  const t = long === 0 ? 0 : Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / long))
  return Math.hypot(x - (ax + t * dx), y - (ay + t * dy))
}
