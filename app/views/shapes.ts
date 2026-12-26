import { CABLE, hang, SIDE, track, wayAt, type Cable, type Spot } from '../../core/cable.ts'
import type { LiftStyle } from '../../core/resort.ts'
import { glyphFor, layOut, LETTER_GAP, pieceWidth, STROKE, type Sign } from '../../core/signs.ts'
import { EIGHTH, FULL, type Scenery } from '../../core/scenery.ts'

type Colour = [red: number, green: number, blue: number]
type Flat = [x: number, y: number]

/** Bytes for each corner: where it is (east, south, the ground there, and above that ground), then its colour. */
export const CORNER = 20
/** Low sun from the north-west. Every shape is lit once, here, which costs the phone nothing later. */
const SUN = [-0.5, -0.5, 0.7].map((v, _, all) => v / Math.hypot(...all)) as [number, number, number]

const STEEL: Colour = [0.16, 0.18, 0.24]
const DARK: Colour = [0.2, 0.22, 0.28]
const SEAT: Colour = [0.86, 0.16, 0.2]
const GLASS: Colour = [0.3, 0.55, 0.78]
/** The purple of the lifts' names on the map: red is only for what carries people. */
const JACKET: Colour = [0.5, 0.24, 0.72]
const RUBBER: Colour = [0.3, 0.32, 0.36]
const SNOW: Colour = [0.97, 0.98, 1]
const GLASS_PANE: Colour = [0.2, 0.26, 0.34]
const FRAME: Colour = [0.93, 0.91, 0.86]
const WOOD: Colour[] = [[0.47, 0.31, 0.2], [0.55, 0.38, 0.25], [0.4, 0.27, 0.19], [0.62, 0.47, 0.34]]
/** The Savoie look: a stone ground floor, dark old wood under the roof, painted shutters. */
const STONE: Colour[] = [[0.74, 0.72, 0.68], [0.66, 0.64, 0.6], [0.8, 0.77, 0.71]]
const MORTAR: Colour = [0.86, 0.85, 0.81]
const OLD_WOOD: Colour = [0.3, 0.2, 0.14]
const SHUTTERS: Colour[] = [[0.36, 0.22, 0.14], [0.2, 0.36, 0.28], [0.62, 0.18, 0.16]]

/** Triangles are kept in blocks of this many corners. */
const BLOCK = 30_000
/** Houses are handed over once there are this many corners. */
const LOT = 4 * BLOCK

/** Collects triangles. */
class Shape {
  private readonly blocks: DataView<ArrayBuffer>[] = []
  /** How many corners there are, all told. */
  corners = 0

  private corner([x, y, ground, above]: Spot, [red, green, blue]: Colour, light: number): void {
    const i = this.corners++ % BLOCK
    if (i === 0) this.blocks.push(new DataView(new ArrayBuffer(BLOCK * CORNER)))
    const block = this.blocks.at(-1)!
    const at = i * CORNER
    block.setFloat32(at, x, true)
    block.setFloat32(at + 4, y, true)
    block.setFloat32(at + 8, ground, true)
    block.setFloat32(at + 12, above, true)
    const shade = (value: number) => Math.min(255, Math.round(value * light * 255))
    block.setUint8(at + 16, shade(red))
    block.setUint8(at + 17, shade(green))
    block.setUint8(at + 18, shade(blue))
  }

  triangle(corners: [Spot, Spot, Spot], colours: Colour | [Colour, Colour, Colour]): void {
    const [a, b, c] = corners.map(([x, y, ground, above]) => [x, y, ground + above]) as [number[], number[], number[]]
    const [u, v] = [b.map((value, i) => value - a[i]!), c.map((value, i) => value - a[i]!)] as [number[], number[]]
    const normal = [u[1]! * v[2]! - u[2]! * v[1]!, u[2]! * v[0]! - u[0]! * v[2]!, u[0]! * v[1]! - u[1]! * v[0]!]
    const facing = normal.reduce((sum, value, i) => sum + value * SUN[i]!, 0) / (Math.hypot(...normal) || 1)
    const light = 0.68 + 0.36 * Math.max(0, facing)
    corners.forEach((corner, i) => this.corner(corner, (Array.isArray(colours[0]) ? colours[i] : colours) as Colour, light))
  }
  square(a: Spot, b: Spot, c: Spot, d: Spot, colour: Colour): void {
    this.triangle([a, b, c], colour)
    this.triangle([a, c, d], colour)
  }
  /** Upright sides around a rectangle, and a lid. */
  box([x0, y0]: Flat, [x1, y1]: Flat, ground: number, from: number, to: number, colour: Colour, lid = true): void {
    const ring: Flat[] = [[x0, y0], [x1, y0], [x1, y1], [x0, y1]]
    ring.forEach((a, i) => {
      const b = ring[(i + 1) % 4]!
      this.square([...a, ground, from], [...b, ground, from], [...b, ground, to], [...a, ground, to], colour)
    })
    if (lid) this.square(...(ring.map((p) => [...p, ground, to]) as [Spot, Spot, Spot, Spot]), colour)
  }

  finish(): ArrayBuffer {
    const all = new Uint8Array(this.corners * CORNER)
    this.blocks.forEach((block, i) => all.set(new Uint8Array(block.buffer, 0, Math.min(block.byteLength, all.length - i * BLOCK * CORNER)), i * BLOCK * CORNER))
    return all.buffer
  }
}

const [TREE_DEEP, TREE_GREEN, FROST]: [Colour, Colour, Colour] = [[0.11, 0.25, 0.2], [0.2, 0.38, 0.3], [0.88, 0.94, 0.97]]
const BARK: Colour = [0.3, 0.22, 0.17]

/** The nth corner, of so many, of a level ring around a tree's trunk. */
const around = (n: number, sides: number, radius: number, above: number): Spot => {
  const angle = (n / sides) * 2 * Math.PI
  return [Math.cos(angle) * radius, Math.sin(angle) * radius, 0, above]
}

/** A tree one metre tall, which is stretched to make all those far off: two tiers, with frost on top. */
export function tree(): ArrayBuffer {
  const SIDES = 7
  const shape = new Shape()
  for (const [from, to, radius, top] of [[0.1, 0.62, 0.2, TREE_GREEN], [0.38, 1, 0.14, FROST]] as [number, number, number, Colour][]) {
    for (let i = 0; i < SIDES; i++) shape.triangle([around(i, SIDES, radius, from), around(i + 1, SIDES, radius, from), [0, 0, 0, to]], [TREE_DEEP, TREE_DEEP, top])
  }
  return shape.finish()
}

/** The same tree seen from near: a trunk, and three layers whose boughs reach out and hang down. */
export function boughTree(): ArrayBuffer {
  const CORNERS_ROUND = 12
  const shape = new Shape()
  const trunk = (n: number, above: number) => around(n, 4, 0.028, above)
  for (let i = 0; i < 4; i++) shape.square(trunk(i, 0), trunk(i + 1, 0), trunk(i + 1, 0.2), trunk(i, 0.2), BARK)
  const layers: [number, number, number, Colour][] = [[0.16, 0.52, 0.25, TREE_GREEN], [0.36, 0.74, 0.19, TREE_GREEN], [0.58, 1, 0.125, FROST]]
  const tip = TREE_DEEP.map((part, i) => part + (TREE_GREEN[i]! - part) * 0.35) as Colour
  layers.forEach(([from, to, radius, top], layer) => {
    // Every other corner is the tip of a bough, and each layer's are over the gaps in the one below.
    const corner = (n: number) => (n % 2 ? around(n + layer, CORNERS_ROUND, radius * 0.6, from + 0.05) : around(n + layer, CORNERS_ROUND, radius, from))
    for (let i = 0; i < CORNERS_ROUND; i++) shape.triangle([corner(i), corner(i + 1), [0, 0, 0, to]], [i % 2 ? TREE_DEEP : tip, TREE_DEEP, top])
  })
  return shape.finish()
}

/**
 * Chalets: a stone ground floor, wooden walls with shuttered windows, balconies on the gable
 * ends, and a low, wide roof with snow on it. `size` is that of the whole box, in metres.
 * They come a few at a time, for each lot to be handed over before the next: a whole village at
 * once takes more memory than some phones will give a page.
 */
export function* chalets({ houses }: Scenery, size: Flat): Generator<ArrayBuffer> {
  let shape = new Shape()
  const [EAVES, GABLES, EDGE] = [1.2, 1.6, 0.35]
  for (let i = 0; i < houses.x.length; i++) {
    const [cx, cy] = [(houses.x[i]! / FULL) * size[0], (houses.y[i]! / FULL) * size[1]]
    const turn = (houses.turn[i]! / FULL) * Math.PI
    const [cos, sin] = [Math.cos(turn), Math.sin(turn)]
    const [low, high] = [houses.low[i]! / EIGHTH, houses.high[i]! / EIGHTH]
    const [u, v, height] = [houses.long[i]! / 20, houses.wide[i]! / 20, houses.height[i]! / 10]
    const at = (along: number, across: number, ground: number, above: number): Spot => [cx + along * cos - across * sin, cy + along * sin + across * cos, ground, above]
    const pick = <T>(from: T[]) => from[(houses.x[i]! + houses.y[i]!) % from.length]!
    // A gentle slope, as on the old farms, so the snow stays on as a blanket.
    const rise = Math.min(height * 0.35, v * 0.45)
    const eave = Math.max(2, height - rise)
    const ridge = eave + rise
    const wood = WOOD[houses.x[i]! % WOOD.length]!
    const stone = pick(STONE)
    const base = eave > 4.5 ? Math.min(2.6, eave * 0.4) : 0
    const walls: [Flat, Flat][] = [[[-u, -v], [u, -v]], [[u, -v], [u, v]], [[u, v], [-u, v]], [[-u, v], [-u, -v]]]
    for (const [a, b] of walls) {
      if (base) {
        shape.square(at(...a, low, -2), at(...b, low, -2), at(...b, high, base), at(...a, high, base), MORTAR)
        stonework(shape, a, b, base, stone, houses.x[i]! + houses.y[i]!, (along, across, above) => at(along, across, high, above))
      }
      shape.square(at(...a, base ? high : low, base || -2), at(...b, base ? high : low, base || -2), at(...b, high, eave), at(...a, high, eave), wood)
      windows(shape, a, b, eave, pick(SHUTTERS), (along, across, above) => at(along, across, high, above))
    }
    for (const end of [-1, 1]) {
      shape.triangle([at(end * u, end * v, high, eave), at(end * u, -end * v, high, eave), at(end * u, 0, high, ridge)], OLD_WOOD)
      // A balcony across the gable end, on the first floor.
      const floor = base + 2.8
      if (floor + 1.5 < eave) {
        const [wall, front, side] = [end * u, end * (u + 1.2), v - 0.3]
        shape.square(at(wall, -side, high, floor), at(front, -side, high, floor), at(front, side, high, floor), at(wall, side, high, floor), OLD_WOOD)
        shape.square(at(front, -side, high, floor - 0.2), at(front, side, high, floor - 0.2), at(front, side, high, floor + 1), at(front, -side, high, floor + 1), OLD_WOOD)
        for (const across of [-side, side]) shape.square(at(wall, across, high, floor - 0.2), at(front, across, high, floor - 0.2), at(front, across, high, floor + 1), at(wall, across, high, floor + 1), OLD_WOOD)
      }
    }
    const [long, wide] = [u + GABLES, v + EAVES]
    // How high the roof is at the edge, given how far it sticks out past the walls.
    const edge = eave - (rise * EAVES) / v
    for (const side of [-1, 1]) {
      const [eaveA, eaveB, ridgeB, ridgeA]: [Spot, Spot, Spot, Spot] = [at(side * long, side * wide, high, edge), at(-side * long, side * wide, high, edge), at(-side * long, 0, high, ridge), at(side * long, 0, high, ridge)]
      shape.square(eaveA, eaveB, ridgeB, ridgeA, SNOW)
      // The roof's thickness, dark wood, along the eaves and up each gable.
      const down = (spot: Spot): Spot => [spot[0], spot[1], spot[2], spot[3] - EDGE]
      shape.square(eaveA, eaveB, down(eaveB), down(eaveA), OLD_WOOD)
      shape.square(down(eaveA), down(eaveB), down(ridgeB), down(ridgeA), OLD_WOOD)
      for (const [e, r] of [[eaveA, ridgeA], [eaveB, ridgeB]] as [Spot, Spot][]) shape.square(e, r, down(r), down(e), OLD_WOOD)
    }
    if (shape.corners >= LOT) {
      yield shape.finish()
      shape = new Shape()
    }
  }
  yield shape.finish()
}

/**
 * Rough stones in courses, from the ground to the top of the stone floor, standing just proud of
 * the mortar from a to b: each a different length and shade, the joints staggered course to course.
 */
function stonework(shape: Shape, a: Flat, b: Flat, top: number, stone: Colour, seed: number, at: (along: number, across: number, above: number) => Spot): void {
  const [COURSE, JOINT] = [0.5, 0.06]
  const long = Math.hypot(b[0] - a[0], b[1] - a[1])
  const middle: Flat = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]
  const out = Math.hypot(...middle) || 1
  const [ox, oy] = [middle[0] / out, middle[1] / out]
  const [dx, dy] = [(b[0] - a[0]) / long, (b[1] - a[1]) / long]
  const spot = (along: number, up: number) => at(a[0] + dx * along + ox * 0.04, a[1] + dy * along + oy * 0.04, up)
  // A fixed jumble, the same every time the map opens.
  let state = seed * 2654435761 >>> 0
  const random = () => ((state = (state * 1664525 + 1013904223) >>> 0) / 2 ** 32)
  // From below the ground, so that on a slope the lowest course sits in it.
  for (let bottom = -2, row = 0; bottom < top - 0.1; bottom += COURSE, row++) {
    const height = Math.min(COURSE, top - bottom) - JOINT
    let along = JOINT + (row % 2 ? 0.35 : 0)
    while (along < long - 0.2) {
      const length = Math.min(0.55 + random() * 0.6, long - JOINT - along)
      const shade = 0.88 + random() * 0.2
      shape.square(spot(along, bottom), spot(along + length, bottom), spot(along + length, bottom + height), spot(along, bottom + height), stone.map((v) => v * shade) as Colour)
      along += length + JOINT
    }
  }
}

/** Windows in a white frame, a row to each floor, standing just proud of the wall from a to b. */
function windows(shape: Shape, a: Flat, b: Flat, eave: number, shutter: Colour, at: (along: number, across: number, above: number) => Spot): void {
  const [FLOOR, APART, WIDE, TALL, SILL] = [2.8, 3.2, 1.1, 1.3, 1]
  const long = Math.hypot(b[0] - a[0], b[1] - a[1])
  const count = Math.floor((long - 1) / APART)
  if (count < 1) return
  // Outwards: the wall's middle, seen from the middle of the house.
  const middle: Flat = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]
  const out = Math.hypot(...middle) || 1
  const [ox, oy] = [middle[0] / out, middle[1] / out]
  const [dx, dy] = [(b[0] - a[0]) / long, (b[1] - a[1]) / long]
  const pane = (along: number, bottom: number, grow: number, proud: number, colour: Colour, wide = WIDE) => {
    const spot = (side: number, up: number) => at(a[0] + dx * (along + side) + ox * proud, a[1] + dy * (along + side) + oy * proud, up)
    const [left, right] = [-wide / 2 - grow, wide / 2 + grow]
    const [low, top] = [bottom - grow, bottom + TALL + grow]
    shape.square(spot(left, low), spot(right, low), spot(right, top), spot(left, top), colour)
  }
  for (let bottom = SILL; bottom + TALL < eave - 0.3; bottom += FLOOR) {
    for (let i = 0; i < count; i++) {
      const along = (long - (count - 1) * APART) / 2 + i * APART
      pane(along, bottom, 0.12, 0.04, FRAME)
      pane(along, bottom, 0, 0.07, GLASS_PANE)
      for (const side of [-1, 1]) pane(along + side * (WIDE / 2 + 0.42), bottom, 0, 0.05, shutter, 0.55)
    }
  }
}

/** Everything about the lifts that stands still, and the cables that things hang from. */
export function liftWorks(lifts: { line: Spot[]; style: LiftStyle }[]): { shape: ArrayBuffer; cables: Cable[][] } {
  const shape = new Shape()
  const cables = lifts.map(({ line, style }) => {
    // A funicular runs in a tunnel: nothing to see above ground.
    if (style.type === 'train') return []
    if (style.type === 'carpet') {
      for (let i = 1; i < line.length; i++) belt(shape, line[i - 1]!, line[i]!)
      return [track(line, BELT)]
    }
    line.forEach(([x, y, ground], i) => {
      const [dx, dy] = wayAt(line, i)
      const ARM = SIDE + 0.4
      shape.box([x - 0.45, y - 0.45], [x + 0.45, y + 0.45], ground, -6, CABLE + 0.6, STEEL)
      const tip = (side: number, forward: number, up: number): Spot => [x - dy * ARM * side + dx * forward, y + dx * ARM * side + dy * forward, ground, CABLE + up]
      for (const forward of [-0.35, 0.35]) shape.square(tip(1, forward, 0), tip(-1, forward, 0), tip(-1, 0, 0.7), tip(1, 0, 0.7), STEEL)
    })
    const sides = hang(line)
    for (const { spots } of sides) {
      for (let i = 1; i < spots.length; i++) {
        const [a, b] = [spots[i - 1]!, spots[i]!]
        const [dx, dy] = wayAt(spots, i)
        const THICK = 0.13
        for (const [x, y, z] of [[-dy * THICK, dx * THICK, 0], [0, 0, THICK]] as const) {
          const move = (spot: Spot, way: number): Spot => [spot[0] + x * way, spot[1] + y * way, spot[2], spot[3] + z * way]
          shape.square(move(a, -1), move(b, -1), move(b, 1), move(a, 1), STEEL)
        }
      }
    }
    return sides
  })
  return { shape: shape.finish(), cables }
}

/** A carpet's belt is this far above the ground. Metres. */
const BELT = 0.8

/** A moving carpet: a strip to stand on, with a low rail along each side in the steel of the other lifts. */
function belt(shape: Shape, a: Spot, b: Spot): void {
  const [dx, dy] = wayAt([a, b], 0)
  const beside = (spot: Spot, side: number, up: number): Spot => [spot[0] - dy * side, spot[1] + dx * side, spot[2], up]
  shape.square(beside(a, -0.8, BELT), beside(b, -0.8, BELT), beside(b, 0.8, BELT), beside(a, 0.8, BELT), RUBBER)
  for (const side of [-1, 1]) shape.square(beside(a, side, -1), beside(b, side, -1), beside(b, side, 1.1), beside(a, side, 1.1), STEEL)
}

const ROOF: Colour = [0.93, 0.94, 0.96]

/**
 * A funicular car on the ground, facing uphill towards +x. It is built in steps, as real ones
 * are, so that each part stays level on the slope.
 */
export function funicularCar(): ArrayBuffer {
  const shape = new Shape()
  for (const step of [-1, 0, 1]) {
    const [front, back] = [step * 3.2 + 1.6, step * 3.2 - 1.6]
    const floor = 0.5 + step * 0.9
    shape.box([back, -0.9], [front, 0.9], 0, 0, floor, DARK)
    shape.box([back, -1.15], [front, 1.15], 0, floor, floor + 1, SEAT)
    shape.box([back + 0.05, -1.12], [front - 0.05, 1.12], 0, floor + 1, floor + 1.9, GLASS)
    shape.box([back, -1.15], [front, 1.15], 0, floor + 1.9, floor + 2.15, ROOF)
  }
  return shape.finish()
}

/** What hangs from a lift's cable, which is above its middle, or stands on a carpet's belt. It travels towards +x. */
export function hanging({ type, bubble, bar }: LiftStyle): ArrayBuffer {
  const shape = new Shape()
  if (type === 'tram') {
    // A cable car's one big cabin: wheels running on the cable, a long arm down, and room for a crowd.
    shape.box([-1.4, -0.35], [1.4, 0.35], 0, -0.3, 0.45, DARK)
    shape.box([-0.15, -0.15], [0.15, 0.15], 0, -2.6, -0.3, DARK)
    shape.box([-0.8, -0.8], [0.8, 0.8], 0, -2.9, -2.6, STEEL)
    shape.box([-3.2, -1.7], [3.2, 1.7], 0, -4.2, -2.9, ROOF)
    shape.box([-3.15, -1.65], [3.15, 1.65], 0, -6, -4.2, GLASS)
    shape.box([-3.2, -1.7], [3.2, 1.7], 0, -7.1, -6, SEAT)
  } else if (type === 'cabin') {
    shape.box([-0.1, -0.1], [0.1, 0.1], 0, -1.6, 0.2, DARK)
    shape.box([-1.2, -1.2], [1.2, 1.2], 0, -4.4, -3.4, SEAT)
    shape.box([-1.2, -1.2], [1.2, 1.2], 0, -3.4, -2, GLASS)
    shape.box([-1.3, -1.3], [1.3, 1.3], 0, -2, -1.6, SEAT)
  } else if (type === 'carpet') {
    // Someone small on skis, which reach down into the belt so that they never float where it slopes.
    for (const side of [-0.16, 0.16]) shape.box([-0.6, side - 0.07], [0.6, side + 0.07], 0, -0.15, 0.1, DARK)
    shape.box([-0.15, -0.23], [0.15, 0.23], 0, 0.1, 0.6, DARK)
    shape.box([-0.2, -0.3], [0.2, 0.3], 0, 0.6, 1.15, JACKET)
    shape.box([-0.14, -0.14], [0.14, 0.14], 0, 1.15, 1.45, ROOF)
  } else if (type === 'drag') {
    if (bar === 'rope') {
      // Only a handle to hold, low on the rope.
      shape.box([-0.06, -0.06], [0.06, 0.06], 0, -1, 0.2, DARK)
      shape.box([-0.1, -0.3], [0.1, 0.3], 0, -1.2, -1, SEAT)
    } else {
      shape.box([-0.08, -0.08], [0.08, 0.08], 0, -5.5, 0.2, DARK)
      // A button: a disc to sit on, for one. A T-bar: a bar across, for two side by side.
      if (bar === 'button') shape.box([-0.4, -0.4], [0.4, 0.4], 0, -5.8, -5.5, SEAT)
      else {
        shape.box([-0.12, -1.1], [0.12, 1.1], 0, -5.7, -5.5, SEAT)
        for (const side of [-1, 1]) shape.box([-0.1, side * 1.1 - 0.1], [0.1, side * 1.1 + 0.1], 0, -6, -5.5, SEAT)
      }
    }
  } else {
    shape.box([-0.1, -0.1], [0.1, 0.1], 0, -3, 0.2, DARK)
    shape.box([-0.6, -1.5], [0.6, 1.5], 0, -3.9, -3.6, SEAT)
    shape.box([-0.75, -1.5], [-0.5, 1.5], 0, -3.6, -2.5, SEAT)
    shape.box([0.6, -1.2], [0.8, 1.2], 0, -4.7, -4.55, DARK)
    if (bubble) {
      // From over their heads, round in front of them, down to their knees.
      const curve: Flat[] = [[-0.6, -1.8], [0.3, -1.7], [1, -2.2], [1.2, -3], [1, -3.6]]
      for (let i = 1; i < curve.length; i++) {
        const [[x0, z0], [x1, z1]] = [curve[i - 1]!, curve[i]!]
        shape.square([x0, -1.6, 0, z0], [x0, 1.6, 0, z0], [x1, 1.6, 0, z1], [x1, -1.6, 0, z1], GLASS)
      }
    }
  }
  return shape.finish()
}

/** Paint for cars: black, white, greys and a deep blue, as large off-roaders mostly come. */
export const CAR_PAINT: Colour[] = [[0.08, 0.09, 0.1], [0.93, 0.93, 0.92], [0.42, 0.44, 0.46], [0.7, 0.72, 0.74], [0.12, 0.2, 0.34], [0.36, 0.1, 0.12]]
const TYRE: Colour = [0.1, 0.1, 0.11]
const RIM: Colour = [0.56, 0.58, 0.61]
const TRIM: Colour = [0.06, 0.06, 0.07]
const TINT: Colour = [0.13, 0.16, 0.2]
const HEADLIGHT: Colour = [1, 1, 0.96]
const TAIL_LIGHT: Colour = [0.85, 0.08, 0.1]
const COACH: Colour = [0.93, 0.95, 0.97]
/** Where the car's wheels are along it, front and back. Metres. */
const WHEELS = [-1.45, 1.55]
const COACH_STRIPE: Colour = [0.05, 0.4, 0.78]

/**
 * A side view, (along, up) in order round its edge and bulging outwards, made solid
 * between two sides. For shapes that a box would make too blocky.
 */
function extrude(shape: Shape, side: Flat[], from: number, to: number, colour: Colour): void {
  const at = ([x, z]: Flat, y: number): Spot => [x, y, 0, z]
  side.forEach((a, i) => {
    const b = side[(i + 1) % side.length]!
    shape.square(at(a, from), at(b, from), at(b, to), at(a, to), colour)
  })
  for (let i = 1; i < side.length - 1; i++) {
    shape.triangle([at(side[0]!, to), at(side[i]!, to), at(side[i + 1]!, to)], colour)
    shape.triangle([at(side[0]!, from), at(side[i + 1]!, from), at(side[i]!, from)], colour)
  }
}

/**
 * A rounded solid from a side view, (along, up, half its width there) in order round its edge.
 * Each point can be narrower than the last, so glass leans in and a nose tapers, as on a real car.
 */
function solid(shape: Shape, side: [x: number, z: number, half: number][], colour: Colour): void {
  const at = ([x, z, half]: [number, number, number], sign: number): Spot => [x, sign * half, 0, z]
  side.forEach((a, i) => {
    const b = side[(i + 1) % side.length]!
    shape.square(at(a, -1), at(b, -1), at(b, 1), at(a, 1), colour)
  })
  for (let i = 1; i < side.length - 1; i++) {
    shape.triangle([at(side[0]!, 1), at(side[i]!, 1), at(side[i + 1]!, 1)], colour)
    shape.triangle([at(side[0]!, -1), at(side[i + 1]!, -1), at(side[i]!, -1)], colour)
  }
}

/** A circle as a side view, or part of one. */
const arc = (x: number, z: number, r: number, from = 0, to = 2 * Math.PI, steps = 12): Flat[] =>
  Array.from({ length: steps }, (_, i) => {
    const angle = from + ((to - from) * i) / (steps - (to - from < 2 * Math.PI ? 1 : 0))
    return [x + r * Math.cos(angle), z + r * Math.sin(angle)]
  })

/** A flat shape facing outwards from the side at `y`, seen only from that side. Kept light, as there are many cars. */
function face(shape: Shape, outline: Flat[], y: number, colour: Colour): void {
  const at = ([x, z]: Flat): Spot => [x, y, 0, z]
  for (let i = 1; i < outline.length - 1; i++) {
    const corners: [Spot, Spot, Spot] = [at(outline[0]!), at(outline[i]!), at(outline[i + 1]!)]
    shape.triangle(y > 0 ? corners : [corners[0], corners[2], corners[1]], colour)
  }
}

/** A wheel: a round tyre, a dark wheel face, and a bright rim with five spokes and a hub. */
function wheel(shape: Shape, x: number, inner: number, outer: number): void {
  const out = Math.sign(outer)
  const [z, ROUND] = [0.41, 18]
  extrude(shape, arc(x, z, 0.41, 0, 2 * Math.PI, ROUND), inner, outer, TYRE)
  face(shape, arc(x, z, 0.3, 0, 2 * Math.PI, ROUND), outer + out * 0.006, TRIM)
  const [rimOut, rimIn] = [arc(x, z, 0.3, 0, 2 * Math.PI, ROUND), arc(x, z, 0.265, 0, 2 * Math.PI, ROUND)]
  for (let i = 0; i < ROUND; i++) {
    const j = (i + 1) % ROUND
    face(shape, [rimOut[i]!, rimOut[j]!, rimIn[j]!, rimIn[i]!], outer + out * 0.012, RIM)
  }
  for (let i = 0; i < 5; i++) {
    const angle = (i * 2 * Math.PI) / 5 + Math.PI / 2
    const along = (r: number, side: number): Flat => [x + r * Math.cos(angle) - side * Math.sin(angle), z + r * Math.sin(angle) + side * Math.cos(angle)]
    face(shape, [along(0.06, -0.035), along(0.27, -0.022), along(0.27, 0.022), along(0.06, 0.035)], outer + out * 0.012, RIM)
  }
  face(shape, arc(x, z, 0.07, 0, 2 * Math.PI, 8), outer + out * 0.016, RIM)
}

/** A car or a bus on the road, pointing along x, its wheels on the ground. Metres. */
export function vehicle(kind: 'car' | 'bus', paint: Colour = COACH): ArrayBuffer {
  const shape = new Shape()
  if (kind === 'car') {
    // A large luxury off-roader, about 4.9 m long: a long flat bonnet, short overhangs,
    // a raked windscreen and tailgate, and tinted glass all round under a black floating roof.
    // Proportions from the side: wheelbase 3 m, sills 0.3 m up, the window line 1.2 m,
    // the roof 1.77 m, a long flat bonnet and a raked windscreen.
    solid(shape, [
      [-2.25, 0.36, 0.97], [2.19, 0.36, 0.97], [2.32, 0.56, 0.97], [2.33, 0.9, 0.97], [2.25, 1.02, 0.97],
      [2.05, 1.08, 0.97], [1.02, 1.2, 0.97], [-2.3, 1.22, 0.97], [-2.35, 1.1, 0.97], [-2.36, 0.56, 0.97],
    ], paint)
    // A thin black sill between the wheels, dark lower grilles, and black arches over the wheels.
    extrude(shape, [[-0.92, 0.3], [1.02, 0.3], [1.02, 0.4], [-0.92, 0.4]], -0.99, 0.99, TRIM)
    shape.box([2.29, -0.7], [2.34, 0.7], 0, 0.4, 0.52, TRIM)
    shape.box([-2.38, -0.6], [-2.34, 0.6], 0, 0.38, 0.46, TRIM)
    for (const y of [-1, 1]) {
      for (const x of WHEELS) {
        const [outer, inner] = [arc(x, 0.41, 0.53, 0, Math.PI, 13), arc(x, 0.41, 0.44, 0, Math.PI, 13)]
        for (let i = 1; i < 13; i++) face(shape, [outer[i - 1]!, outer[i]!, inner[i]!, inner[i - 1]!], y * 0.985, TRIM)
      }
    }
    // Glass leaning in towards the roof, and the roof floating above it, black, with a small spoiler.
    solid(shape, [[1.02, 1.2, 0.92], [-2.28, 1.22, 0.92], [-2.16, 1.68, 0.76], [0.25, 1.72, 0.76]], TINT)
    solid(shape, [[-2.2, 1.67, 0.78], [0.29, 1.71, 0.78], [0.23, 1.77, 0.76], [-2.22, 1.75, 0.76]], TRIM)
    shape.box([-2.28, -0.72], [-2.0, 0.72], 0, 1.72, 1.79, TRIM)
    // Black pillars between the side windows.
    for (const y of [-1, 1]) for (const x of [-0.4, -1.5]) shape.box([x, y * 0.75], [x + 0.1, y * 0.935], 0, 1.21, 1.7, TRIM)
    // The bonnet: a raised middle, and a black line where it meets the windscreen.
    solid(shape, [[2, 1.08, 0.55], [1.1, 1.2, 0.6], [1.1, 1.23, 0.52], [1.95, 1.11, 0.48]], paint)
    shape.box([0.94, -0.92], [1.1, 0.92], 0, 1.19, 1.23, TRIM)
    for (const y of [-1, 1]) {
      const at = (x: number, half: number, z: number): Spot => [x, y * (half + 0.006), 0, z]
      shape.square(at(1.04, 0.925, 1.2), at(0.86, 0.925, 1.2), at(0.11, 0.765, 1.72), at(0.27, 0.765, 1.72), TRIM)
      shape.square(at(0.27, 0.765, 1.72), at(0.11, 0.765, 1.72), at(0.86, 0.925, 1.2), at(1.04, 0.925, 1.2), TRIM)
    }
    // Snow on the roof, as on every car up a mountain in winter.
    solid(shape, [[-2.0, 1.75, 0.7], [0.12, 1.77, 0.7], [0.07, 1.82, 0.64], [-1.95, 1.8, 0.64]], SNOW)
    // Slim headlights wrapping round the nose, a dark grille, and a light bar across the tailgate.
    for (const y of [-1, 1]) {
      shape.box([2.23, y * 0.42], [2.34, y * 0.9], 0, 0.9, 0.96, HEADLIGHT)
      shape.box([2.05, y * 0.88], [2.27, y * 0.93], 0, 0.91, 0.95, HEADLIGHT)
      shape.box([-2.37, y * 0.62], [-2.2, y * 0.97], 0, 1.04, 1.1, TAIL_LIGHT)
      // The vent on each front wing, a black mirror and the door seams.
      shape.box([1.6, y * 0.98], [1.9, y * 0.99], 0, 0.95, 0.99, TRIM)
      shape.box([0.84, y * 0.97], [1.09, y * 1.16], 0, 1.2, 1.34, TRIM)
      for (const x of [0.95, -0.35]) shape.box([x, y * 0.975], [x + 0.02, y * 0.99], 0, 0.5, 1.2, TRIM)
      for (const x of WHEELS) wheel(shape, x, y * 0.76, y * 1.0)
    }
    shape.box([-2.38, -0.62], [-2.34, 0.62], 0, 1.05, 1.09, TAIL_LIGHT)
    shape.box([2.31, -0.42], [2.35, 0.42], 0, 0.55, 0.8, TRIM)
  } else {
    shape.box([-4.6, -1.2], [4.6, 1.2], 0, 0.35, 1.3, COACH_STRIPE)
    shape.box([-4.6, -1.2], [4.6, 1.2], 0, 1.3, 2.45, GLASS_PANE)
    shape.box([-4.6, -1.2], [4.6, 1.2], 0, 2.45, 3.05, COACH)
    shape.box([-4.4, -1.05], [4.4, 1.05], 0, 3.05, 3.15, SNOW)
    for (const x of [-2.9, 2.8]) shape.box([x - 0.5, -1.23], [x + 0.5, 1.23], 0, 0, 0.95, TYRE)
  }
  return shape.finish()
}

/** Weathered larch, darker with age: one shade per piece, so they read as separate timbers. */
const OLD_LARCH: Colour[] = [[0.3, 0.22, 0.16], [0.26, 0.19, 0.14], [0.34, 0.25, 0.18]]
/** Words carved and painted pale on a plank. */
const CARVED: Colour = [0.9, 0.88, 0.8]
/** Snow lies on whatever faces up. */
const DUSTING: Colour = [0.95, 0.97, 1]
/** Checker plate, in two tones, and the paint of a small badge on it. */
const PLATE: Colour[] = [[0.74, 0.76, 0.79], [0.62, 0.64, 0.67]]
const BADGE: Colour = [0.85, 0.2, 0.17]

const fromHex = (hex: string): Colour => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255) as Colour

/**
 * A bar between two points on the face of a sign, `wide` across, from `back` to `front`,
 * with square ends. Faces pointing up get a dusting of snow. Corners are [along, up].
 */
function bar(shape: Shape, a: Flat, b: Flat, wide: number, back: number, front: number, colour: Colour, frontColour = colour): void {
  const length = Math.hypot(b[0] - a[0], b[1] - a[1])
  if (length === 0) return
  const [ux, uz] = [(b[0] - a[0]) / length, (b[1] - a[1]) / length]
  const [nx, nz] = [-uz, ux]
  const [h, w] = [wide / 2, wide / 2]
  const ring: Flat[] = [
    [a[0] - ux * h - nx * w, a[1] - uz * h - nz * w],
    [b[0] + ux * h - nx * w, b[1] + uz * h - nz * w],
    [b[0] + ux * h + nx * w, b[1] + uz * h + nz * w],
    [a[0] - ux * h + nx * w, a[1] - uz * h + nz * w],
  ]
  const at = ([x, z]: Flat, y: number): Spot => [x, y, 0, z]
  // Wound so that every face points outwards, and is lit as it should be.
  shape.square(at(ring[3]!, front), at(ring[2]!, front), at(ring[1]!, front), at(ring[0]!, front), frontColour)
  shape.square(at(ring[0]!, back), at(ring[1]!, back), at(ring[2]!, back), at(ring[3]!, back), colour)
  ring.forEach((p, i) => {
    const q = ring[(i + 1) % 4]!
    // Which way this side faces, in the sign's own upright plane.
    const [ex, ez] = [q[0] - p[0], q[1] - p[1]]
    const up = -ex / (Math.hypot(ex, ez) || 1)
    shape.square(at(p, front), at(q, front), at(q, back), at(p, back), up > 0.6 ? DUSTING : colour)
  })
}

/**
 * A stroke along a line on the face of a sign, `wide` across, joined smoothly at its bends,
 * with square ends unless it closes on itself. Faces pointing up get a dusting of snow.
 */
function stroke(shape: Shape, line: Flat[], wide: number, back: number, front: number, colour: Colour): void {
  const closed = line.length > 2 && Math.hypot(line[0]![0] - line.at(-1)![0], line[0]![1] - line.at(-1)![1]) < 1e-6
  const points = closed ? line.slice(0, -1) : line
  const n = points.length
  if (n < 2) return
  const h = wide / 2
  const normalOf = (a: Flat, b: Flat): Flat => {
    const length = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1
    return [-(b[1] - a[1]) / length, (b[0] - a[0]) / length]
  }
  const segments = closed ? n : n - 1
  const normals = Array.from({ length: segments }, (_, i) => normalOf(points[i]!, points[(i + 1) % n]!))
  const left: Flat[] = []
  const right: Flat[] = []
  points.forEach((p, i) => {
    const before = closed ? normals[(i - 1 + n) % n]! : normals[Math.max(0, i - 1)]!
    const after = closed ? normals[i % n]! : normals[Math.min(segments - 1, i)]!
    const sum: Flat = [before[0] + after[0], before[1] + after[1]]
    const length = Math.hypot(...sum) || 1
    const miter: Flat = [sum[0] / length, sum[1] / length]
    const reach = h / Math.max(0.5, miter[0] * after[0] + miter[1] * after[1])
    let [x, z] = p
    // Square ends: carried on half a width past the line's ends.
    if (!closed && (i === 0 || i === n - 1)) {
      const [nx, nz] = i === 0 ? normals[0]! : normals.at(-1)!
      const out = i === 0 ? -1 : 1
      x += nz * h * out
      z += -nx * h * out
    }
    left.push([x + miter[0] * reach, z + miter[1] * reach])
    right.push([x - miter[0] * reach, z - miter[1] * reach])
  })
  const at = ([x, z]: Flat, y: number): Spot => [x, y, 0, z]
  const side = (p: Flat, q: Flat) => {
    const [ex, ez] = [q[0] - p[0], q[1] - p[1]]
    const up = -ex / (Math.hypot(ex, ez) || 1)
    shape.square(at(p, front), at(q, front), at(q, back), at(p, back), up > 0.6 ? DUSTING : colour)
  }
  for (let i = 0; i < segments; i++) {
    const j = (i + 1) % n
    shape.square(at(left[i]!, front), at(left[j]!, front), at(right[j]!, front), at(right[i]!, front), colour)
    shape.square(at(right[i]!, back), at(right[j]!, back), at(left[j]!, back), at(left[i]!, back), colour)
    side(right[i]!, right[j]!)
    side(left[j]!, left[i]!)
  }
  if (!closed) {
    side(right[n - 1]!, left[n - 1]!)
    side(left[0]!, right[0]!)
  }
}

/**
 * Big letters for photos, standing on the ground, as read from the front: along runs from
 * left to right, the front faces +y, up is up. Metres, from the middle of its foot.
 */
export function photoSign(sign: Sign): ArrayBuffer {
  const shape = new Shape()
  const { starts, stretch, length } = layOut(sign)
  const left = -length / 2
  const [back, front] = [-sign.thick / 2, sign.thick / 2]
  const lift = sign.base?.tall ?? 0

  if (sign.base) {
    // A plinth of checker plate, a little longer than the letters, with the badge at its left end.
    const { tall, deep } = sign.base
    const [from, to] = [left - 0.25, -left + 0.25]
    const STEP = 0.25
    for (let x = from; x < to - 1e-6; x += STEP) {
      const next = Math.min(to, x + STEP)
      const tone = PLATE[Math.round((x - from) / STEP) % 2]!
      shape.square([x, deep / 2 + 0.005, 0, tall], [next, deep / 2 + 0.005, 0, tall], [next, deep / 2 + 0.005, 0, 0], [x, deep / 2 + 0.005, 0, 0], tone)
    }
    shape.box([from, -deep / 2], [to, deep / 2], 0, 0, tall, PLATE[1]!)
    shape.box([from + 0.15, deep / 2], [from + 0.45, deep / 2 + 0.01], 0, 0.06, 0.26, BADGE)
  }

  sign.pieces.forEach((piece, i) => {
    const x0 = left + starts[i]!
    const wood = OLD_LARCH[i % OLD_LARCH.length]!
    const paint = piece.colour ? fromHex(piece.colour) : wood
    if (piece.plank) {
      const wide = pieceWidth(piece) * stretch
      // As tall as the letters beside it, top and bottom. A bar runs half its width past each end.
      const margin = piece.tall * (STROKE / 2 - (sign.stroke ?? STROKE) / 2)
      const [foot, top] = [lift + margin + wide / 2, lift + piece.tall - margin - wide / 2]
      bar(shape, [x0 + wide / 2, foot], [x0 + wide / 2, Math.max(foot + 0.01, top)], wide, back, front, paint)
      // The word up it, bottom to top, each letter turned a quarter to the left.
      const letters = [...piece.text].map((letter) => glyphFor(letter)).filter((glyph) => glyph !== null)
      const along = letters.reduce((sum, glyph) => sum + glyph.advance, 0) + LETTER_GAP * (letters.length - 1)
      // As big as fits: most of the plank's width, and most of its height.
      const size = Math.min(wide * 0.8, (piece.tall * 0.85) / along)
      const run = along * size
      const ink = piece.ink ? fromHex(piece.ink) : CARVED
      let up = lift + piece.tall / 2 - run / 2
      for (const glyph of letters) {
        // A letter's x runs up the plank, and its height runs across it, right to left.
        const place = ([gx, gz]: Flat): Flat => [x0 + wide / 2 + size / 2 - gz * size, up + gx * size]
        for (const line of glyph.strokes) stroke(shape, line.map(place), (sign.stroke ?? STROKE) * size, front, front + 0.012, ink)
        up += (glyph.advance + LETTER_GAP) * size
      }
      return
    }
    // Letters given a width of their own are spread or squeezed to it.
    const across = stretch * (piece.wide === undefined ? 1 : piece.wide / pieceWidth({ ...piece, wide: undefined }))
    const wide = (sign.stroke ?? STROKE) * piece.tall * Math.min(1, across)
    let x = x0
    for (const letter of piece.text) {
      const glyph = glyphFor(letter)
      if (!glyph) continue
      const place = ([gx, gz]: Flat): Flat => [x + gx * piece.tall * across, lift + gz * piece.tall]
      for (const line of glyph.strokes) stroke(shape, line.map(place), wide, back, front, paint)
      x += (glyph.advance + LETTER_GAP) * piece.tall * across
    }
  })
  return shape.finish()
}
