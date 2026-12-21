import type { LiftStyle } from './resort.ts'

/** Metres east, metres south, the ground's height above the sea there, and the height above that ground. */
export type Spot = [east: number, south: number, ground: number, above: number]

export interface Cable {
  spots: Spot[]
  /** Metres from the start to each spot. */
  along: number[]
}

/** The cable hangs this far above the ground at each pylon, and sags this much at most between them. Metres. */
export const CABLE = 11
const SAG = 4
const STEP = 8
/** Metres from the middle of the lift to the cable on each side. */
export const SIDE = 2.6

const way = ([ax, ay]: Spot, [bx, by]: Spot): [number, number] => {
  const length = Math.hypot(bx - ax, by - ay) || 1
  return [(bx - ax) / length, (by - ay) / length]
}

/** Which way the line runs at one of its points. */
export function wayAt(line: readonly Spot[], i: number): [number, number] {
  return way(line[Math.max(0, i - 1)]!, line[Math.min(line.length - 1, i + 1)]!)
}

/** Points in each half turn round the wheel at either end. */
const TURN = 10

/**
 * A lift's cable as the one loop it is: up one side, round the wheel at the top, down the
 * other side and round the wheel at the bottom, back to where it began.
 */
export function hang(pylons: readonly Spot[]): [loop: Cable] {
  const middle: Spot[] = []
  for (let i = 1; i < pylons.length; i++) {
    const [a, b] = [pylons[i - 1]!, pylons[i]!]
    const length = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2])
    const steps = Math.max(2, Math.round(length / STEP))
    for (let n = i === 1 ? 0 : 1; n <= steps; n++) {
      const t = n / steps
      const part = (k: 0 | 1 | 2) => a[k] + (b[k] - a[k]) * t
      middle.push([part(0), part(1), part(2), CABLE - 4 * t * (1 - t) * Math.min(SAG, (length * length) / 9000)])
    }
  }
  // People ride up on the right.
  const beside = (side: number): Spot[] =>
    middle.map((spot, i) => {
      const [east, south] = wayAt(middle, i)
      return [spot[0] - south * side, spot[1] + east * side, spot[2], spot[3]]
    })
  /** Half a turn round the wheel at one end, from one side to the other, the long way round past the end. */
  const wheel = (end: Spot, [east, south]: [number, number], from: number): Spot[] =>
    Array.from({ length: TURN - 1 }, (_, n) => {
      const angle = ((n + 1) / TURN) * Math.PI
      const [across, ahead] = [from * Math.cos(angle) * SIDE, Math.sin(angle) * SIDE]
      return [end[0] - south * across + east * ahead, end[1] + east * across + south * ahead, end[2], end[3]]
    })
  const top = middle.at(-1)!
  const bottom = middle[0]!
  const [forward, backward] = [wayAt(middle, middle.length - 1), wayAt(middle, 0).map((v) => -v) as [number, number]]
  const loop = [
    ...beside(SIDE),
    ...wheel(top, forward, 1),
    ...beside(-SIDE).reverse(),
    // Facing back down the lift, the down side is on the right.
    ...wheel(bottom, backward, 1),
  ]
  return [measured([...loop, loop[0]!])]
}

function measured(spots: Spot[]): Cable {
  const along = [0]
  for (let i = 1; i < spots.length; i++) {
    const [a, b] = [spots[i - 1]!, spots[i]!]
    along.push(along[i - 1]! + Math.hypot(b[0] - a[0], b[1] - a[1], b[2] + b[3] - a[2] - a[3]))
  }
  return { spots, along }
}

/**
 * Where everything hanging from a loop of cable is, once the cable has moved this far: as near
 * `apart` from each other as fits the loop evenly. Adds six numbers for each: its spot, and the way it goes.
 */
export function hangOn({ spots, along }: Cable, { apart }: Pick<LiftStyle, 'apart'>, moved: number, out: number[]): void {
  const total = along.at(-1)!
  const count = Math.max(1, Math.round(total / apart))
  const gap = total / count
  const first = ((moved % gap) + gap) % gap
  let i = 1
  for (let n = 0; n < count; n++) {
    const at = first + n * gap
    while (i < along.length - 1 && along[i]! < at) i++
    const [a, b] = [spots[i - 1]!, spots[i]!]
    const t = Math.min(1, (at - along[i - 1]!) / (along[i]! - along[i - 1]! || 1))
    out.push(...([0, 1, 2, 3] as const).map((k) => a[k] + (b[k] - a[k]) * t), ...way(a, b))
  }
}
