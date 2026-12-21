/**
 * Cars and buses on the resort's roads. Each road is driven as a loop: up the right-hand side,
 * round at the far end, back down the other side and round again, so nothing ever vanishes.
 * Places are metres east and south of a corner, and metres above the sea.
 */

/** East, south and up. */
export type Place = [east: number, south: number, up: number]

/** From the middle of the road to the middle of a lane. Metres. */
export const LANE = 2.2
/** Points in each half turn at the ends. */
const TURN = 8

export interface Loop {
  spots: Place[]
  /** Metres from the start to each spot. */
  along: number[]
}

/** Which way is right of going from a to b: east and south, a metre long. */
const rightOf = (a: Place, b: Place): [number, number] => {
  const [east, south] = [b[0] - a[0], b[1] - a[1]]
  const length = Math.hypot(east, south) || 1
  // South is down the page, so turning clockwise from (east, south) gives (-south, east).
  return [-south / length, east / length]
}

/** One side of the road, a lane's width to the right of the way it is driven. */
function side(road: Place[]): Place[] {
  return road.map((spot, i) => {
    const before = road[Math.max(0, i - 1)]!
    const after = road[Math.min(road.length - 1, i + 1)]!
    const [east, south] = rightOf(before, after)
    return [spot[0] + east * LANE, spot[1] + south * LANE, spot[2]]
  })
}

/** Half a turn round the end of the road, past its end, from the right-hand lane to the other. */
function turn(end: Place, from: Place): Place[] {
  const right = rightOf(from, end)
  const length = Math.hypot(end[0] - from[0], end[1] - from[1]) || 1
  const ahead = [(end[0] - from[0]) / length, (end[1] - from[1]) / length]
  return Array.from({ length: TURN - 1 }, (_, i) => {
    const angle = (Math.PI * (i + 1)) / TURN
    const [cos, sin] = [Math.cos(angle) * LANE, Math.sin(angle) * LANE]
    return [end[0] + cos * right[0] + sin * ahead[0]!, end[1] + cos * right[1] + sin * ahead[1]!, end[2]]
  })
}

/** The loop a car drives round one road, which needs at least two points. */
export function loop(road: Place[]): Loop {
  const there = side(road)
  const back = side([...road].reverse())
  const spots = [
    ...there,
    ...turn(road.at(-1)!, road.at(-2)!),
    ...back,
    ...turn(road[0]!, road[1]!),
    there[0]!,
  ]
  const along = [0]
  for (let i = 1; i < spots.length; i++) {
    const [a, b] = [spots[i - 1]!, spots[i]!]
    along.push(along[i - 1]! + Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]))
  }
  return { spots, along }
}

/** Where a car is after going this far round a loop, and which way it faces: east, south, up, then east and south a metre long. */
export function placeOn({ spots, along }: Loop, moved: number): [number, number, number, number, number] {
  const total = along.at(-1)!
  const at = ((moved % total) + total) % total
  let i = 1
  while (i < along.length - 1 && along[i]! < at) i++
  const [a, b] = [spots[i - 1]!, spots[i]!]
  const share = (at - along[i - 1]!) / Math.max(1e-9, along[i]! - along[i - 1]!)
  const length = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1
  return [a[0] + (b[0] - a[0]) * share, a[1] + (b[1] - a[1]) * share, a[2] + (b[2] - a[2]) * share, (b[0] - a[0]) / length, (b[1] - a[1]) / length]
}

export type Vehicle = 'car' | 'bus'

/** Who drives round a loop, and where each starts: spread out, but not too evenly. */
export function fleet(total: number, apart: number, buses: number): { kind: Vehicle; start: number }[] {
  const count = Math.max(1, Math.round(total / apart))
  const gap = total / count
  return Array.from({ length: count }, (_, i) => ({
    kind: i < buses && i % 2 === 0 ? 'bus' : 'car',
    // A fixed wobble, the same every time, so that the traffic doesn't look like a train.
    start: i * gap + (((i * 7919) % 13) / 13 - 0.5) * gap * 0.5,
  }))
}
