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

/** Adds the spot this share of the way from a to b, and the way it goes. Done for every chair in every frame, so it makes nothing to throw away. */
function between(a: Spot, b: Spot, t: number, out: number[]): void {
  const [dx, dy] = [b[0] - a[0], b[1] - a[1]]
  const long = Math.hypot(dx, dy) || 1
  out.push(a[0] + dx * t, a[1] + dy * t, a[2] + (b[2] - a[2]) * t, a[3] + (b[3] - a[3]) * t, dx / long, dy / long)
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
    between(a, b, t, out)
  }
}

/** A funicular's two cars sit this far either side of the track's middle, to pass each other. Metres. */
export const PASSING = 1.8

/** A funicular's track or a carpet's belt: its spots this far above the ground, measured from the bottom. It has no way back down. */
export const track = (line: readonly Spot[], above = 0): Cable => measured(line.map(([x, y, ground]): Spot => [x, y, ground, above]))

/** A moving carpet's usual pace, and the fastest one runs. Metres a second. */
const CARPET_PACE = 0.7
const CARPET_FASTEST = 1.2
/** The pace to draw a carpet at. One without a time of its own on the map is given that of any lift, far too fast for a carpet. */
export const carpetPace = (speed: number) => (speed > CARPET_FASTEST ? CARPET_PACE : speed)

/**
 * How far up the track each of a funicular's two cars is, in metres from the bottom, once it has run
 * this many seconds. One goes up as the other comes down, they pass halfway, and both wait at the ends.
 */
export function shuttle(length: number, speed: number, wait: number, seconds: number): [number, number] {
  const trip = length / speed
  const cycle = 2 * (trip + wait)
  const t = ((seconds % cycle) + cycle) % cycle
  const up = t < wait ? 0 : t < wait + trip ? (t - wait) * speed : t < 2 * wait + trip ? length : length - (t - 2 * wait - trip) * speed
  return [up, length - up]
}

/**
 * Adds a funicular's two cars, six numbers each: their spot, set to one side of the track, and the way
 * up it, so that a car always faces uphill. The first car keeps left going up, the second right.
 */
export function carsOn({ spots, along }: Cable, places: readonly [number, number], out: number[]): void {
  places.forEach((at, car) => {
    let i = 1
    while (i < along.length - 1 && along[i]! < at) i++
    const [a, b] = [spots[i - 1]!, spots[i]!]
    const t = Math.max(0, Math.min(1, (at - along[i - 1]!) / (along[i]! - along[i - 1]! || 1)))
    const [dx, dy] = way(a, b)
    const side = car === 0 ? PASSING : -PASSING
    out.push(a[0] + (b[0] - a[0]) * t - dy * side, a[1] + (b[1] - a[1]) * t + dx * side, a[2] + (b[2] - a[2]) * t, 0, dx, dy)
  })
}

/** Adds the spot this far round a cable, and the way it goes there: six numbers. */
function placeAt({ spots, along }: Cable, at: number, out: number[]): void {
  let i = 1
  while (i < along.length - 1 && along[i]! < at) i++
  const [a, b] = [spots[i - 1]!, spots[i]!]
  const t = Math.max(0, Math.min(1, (at - along[i - 1]!) / (along[i]! - along[i - 1]! || 1)))
  between(a, b, t, out)
}

/** How long one side of a lift's loop of cable is, between the wheels at its ends. Metres. */
export const sideOf = ({ along }: Cable) => along.at(-1)! / 2 - Math.PI * SIDE

/**
 * Adds a cable car's two cabins, six numbers each, the first this far up its side of the loop.
 * The other is as far down the far side, so that one comes down as the other goes up.
 */
export function cabinsOn(loop: Cable, up: number, out: number[]): void {
  placeAt(loop, up, out)
  placeAt(loop, sideOf(loop) + Math.PI * SIDE + up, out)
}
