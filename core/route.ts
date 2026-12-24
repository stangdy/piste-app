import { distance, pathLength, stretch } from './geo.ts'
import type { Difficulty, Edge, Graph } from './graph.ts'
import type { Spot } from './locate.ts'
import type { LatLon } from './types.ts'

const ORDER: Difficulty[] = ['novice', 'easy', 'intermediate', 'advanced']
/** Allowance for queueing and getting on and off a lift. A guess, until tracks are recorded. Seconds. */
const LIFT_WAIT = 180
/**
 * Switching runs has to save at least this much. High on purpose: one run all the way
 * is far easier to follow than a quicker mix of several. Seconds.
 */
const CHANGE_OF_RUN = 300
/** A run used for less than this is just the way through to the next thing, unless it is harder. Metres. */
const WAY_THROUGH = 80
/** Nameless pieces shorter than this are not worth mentioning. Metres. */
const MINOR_CONNECTION = 150
const MINOR_RUN = 50

/** Lifts that climb less than this serve beginner areas, and get nobody up the mountain. Metres. */
const BEGINNER_RISE = 30
/** The lifts worth pointing people to. */
export const mainLifts = (graph: Graph): Edge[] => graph.edges.filter((edge) => edge.kind === 'lift' && edge.rise >= BEGINNER_RISE)

/** One thing to do: ride a lift or ski a run. */
export interface Step {
  kind: 'lift' | 'run' | 'link'
  name: string | null
  difficulty: Difficulty | null
  metres: number
  seconds: number
}

/** A stretch of one run or lift, for drawing. Unlike steps, nothing is folded together. */
export interface Piece {
  kind: Edge['kind']
  name: string | null
  difficulty: Difficulty | null
  path: LatLon[]
}

export interface Route {
  steps: Step[]
  pieces: Piece[]
  path: LatLon[]
  metres: number
  seconds: number
  /** Where the route leaves the network, and how far the destination is from there. */
  end: Spot
}

/** A stretch of one edge, in metres along it. */
interface Leg {
  edge: Edge
  from: number
  to: number
}

const share = (edge: Edge, metres: number) => (edge.length === 0 ? 0 : (metres / edge.length) * edge.time)

/** Runs no harder than the limit. Lifts and ungraded level connections are always fine. */
export const upTo = (hardest: Difficulty) => (edge: Edge) =>
  edge.difficulty === null || ORDER.indexOf(edge.difficulty) <= ORDER.indexOf(hardest)

/** The runs on a route that are harder than someone asked for. */
export const harderThan = (hardest: Difficulty, { steps }: Pick<Route, 'steps'>): Step[] => steps.filter((step) => isHarder(step.difficulty, hardest))

/** Which runs someone has had to watch for since their last lift. */
interface Runs {
  /** The last one long enough to count. */
  counted: string | null
  /** The one they are on, and how far they have been on it. */
  current: string | null
  metres: number
  difficulty: Difficulty | null
}
const NO_RUNS: Runs = { counted: null, current: null, metres: 0, difficulty: null }

const isHarder = (a: Difficulty | null, b: Difficulty | null) => ORDER.indexOf(a ?? 'novice') > ORDER.indexOf(b ?? 'novice')

/** Adds a piece of run, and says whether it makes one more change to follow. */
function ski(runs: Runs, edge: Edge, metres: number): { runs: Runs; changed: boolean } {
  if (edge.kind === 'lift') return { runs: NO_RUNS, changed: false }
  // Nameless level connections are never mentioned, so they change nothing.
  if (edge.name === null && edge.difficulty === null) return { runs, changed: false }
  const name = edge.name ?? `unnamed ${edge.line}`
  const same = name === runs.current
  const next: Runs = { ...runs, current: name, metres: metres + (same ? runs.metres : 0), difficulty: edge.difficulty }
  const before = same ? null : runs.difficulty
  const matters = next.metres >= WAY_THROUGH || (!same && runs.current !== null && isHarder(edge.difficulty, before))
  if (!matters || name === runs.counted) return { runs: next, changed: false }
  return { runs: { ...next, counted: name }, changed: runs.counted !== null }
}

/** Part of a way through the network: one edge, and how they came to it. */
interface Move {
  leg: Leg
  seconds: number
  runs: Runs
  before: Move | null
}

/**
 * Two ways to the same place are only rivals if the same changes lie ahead. Otherwise
 * both are kept, as the slower one may turn out to be the simpler.
 */
const situation = (index: number, { counted, current, metres }: Runs) =>
  `${index}|${counted}|${current}|${metres >= WAY_THROUGH ? 'on' : Math.round(metres)}`

/** This close to where a run or lift begins, they could still take any other that begins there. Metres. */
const JUST_STARTED = 50

/**
 * Where someone could set off from. At the top of a lift, GPS can't tell which of
 * several runs they are about to take, so any of them will do, if they are allowed.
 */
export function startsFrom(graph: Graph, spot: Spot, allow: (edge: Edge) => boolean): Spot[] {
  const here = graph.edges[spot.edge]!
  if (spot.along > JUST_STARTED) return [spot]
  const others = graph.edges.flatMap((edge, index): Spot[] =>
    edge.from === here.from && index !== spot.edge ? [{ edge: index, along: 0, away: spot.away }] : [],
  )
  // With no other way on, they have to finish the run they are on, however hard.
  if (others.length === 0) return [spot]
  return [...(allow(here) ? [spot] : []), ...others.filter((other) => allow(graph.edges[other.edge]!))]
}

/**
 * The best way along the network to any of the goals, or null if there is none. Fewer
 * changes of run come first, unless that takes much longer.
 * Whatever run or lift the skier is already on can be finished, allowed or not.
 */
export function findRoute(graph: Graph, start: Spot | readonly Spot[], goals: readonly Spot[], allow: (edge: Edge) => boolean): Route | null {
  const { edges } = graph
  const starts = 'edge' in start ? [start] : start
  const open: Move[] = []
  const best = new Map<string, number>()
  let found: { move: Move; goal: Spot } | null = null

  const move = (before: Move | null, edge: Edge, from: number, to: number): Move => {
    const skied = ski(before?.runs ?? NO_RUNS, edge, to - from)
    const extra = !before || to === from ? 0 : edge.kind === 'lift' ? LIFT_WAIT : skied.changed ? CHANGE_OF_RUN : 0
    return { leg: { edge, from, to }, seconds: (before?.seconds ?? 0) + extra + share(edge, to - from), runs: skied.runs, before }
  }
  const visit = (index: number, next: Move) => {
    const key = situation(index, next.runs)
    if (next.seconds >= (best.get(key) ?? Infinity)) return
    best.set(key, next.seconds)
    push(open, next)
  }
  const arrive = (goal: Spot, last: Move) => {
    if (last.seconds < (found?.move.seconds ?? Infinity)) found = { move: last, goal }
  }

  const ways = starts.flatMap((start): Spot[] => {
    const here = edges[start.edge]!
    // A level connection can be left by either end.
    const reverse = edges.findIndex((edge) => edge.line === here.line && edge.kind === here.kind && edge.from === here.to && edge.to === here.from)
    return reverse < 0 ? [start] : [start, { edge: reverse, along: edges[reverse]!.length - start.along, away: start.away }]
  })
  for (const way of ways) {
    const edge = edges[way.edge]!
    for (const goal of goals) if (goal.edge === way.edge && goal.along >= way.along) arrive(goal, move(null, edge, way.along, goal.along))
    visit(way.edge, move(null, edge, way.along, edge.length))
  }

  for (let next = pop(open); next && next.seconds < ((found as { move: Move } | null)?.move.seconds ?? Infinity); next = pop(open)) {
    const at = next.leg.edge.to
    for (const goal of goals) {
      const edge = edges[goal.edge]!
      // Reaching the start of a run is fine even if the run itself is too hard.
      if (edge.from === at && (goal.along === 0 || allow(edge))) arrive(goal, move(next, edge, 0, goal.along))
    }
    edges.forEach((edge, index) => {
      if (edge.from === at && allow(edge)) visit(index, move(next!, edge, 0, edge.length))
    })
  }
  if (!found) return null

  const { goal, move: last } = found as { move: Move; goal: Spot }
  const legs: Leg[] = []
  for (let step: Move | null = last; step; step = step.before) legs.unshift(step.leg)
  return describe(legs.filter((leg) => leg.to > leg.from), goal, starts.some((start) => edges[start.edge]!.kind === 'lift'))
}

/** A heap: the quickest move is always first. */
function push(heap: Move[], item: Move): void {
  let i = heap.push(item) - 1
  while (i > 0) {
    const parent = (i - 1) >> 1
    if (heap[parent]!.seconds <= item.seconds) break
    heap[i] = heap[parent]!
    i = parent
  }
  heap[i] = item
}

function pop(heap: Move[]): Move | undefined {
  const first = heap[0]
  const item = heap.pop()
  if (!item || heap.length === 0) return first
  let i = 0
  for (;;) {
    let child = 2 * i + 1
    if (child >= heap.length) break
    if (child + 1 < heap.length && heap[child + 1]!.seconds < heap[child]!.seconds) child++
    if (heap[child]!.seconds >= item.seconds) break
    heap[i] = heap[child]!
    i = child
  }
  heap[i] = item
  return first
}

function describe(legs: Leg[], end: Spot, offLift: boolean): Route {
  const path: LatLon[] = []
  const all: Step[] = []
  const pieces: Piece[] = []
  for (const { edge, from, to } of legs) {
    const part = stretch(edge.path, from, to)
    pieces.push({ kind: edge.kind, name: edge.name, difficulty: edge.difficulty, path: part })
    for (const point of part) {
      const last = path.at(-1)
      if (!last || distance(last, point) > 0.5) path.push(point)
    }
    const step: Step = {
      kind: edge.kind,
      name: edge.name,
      difficulty: edge.difficulty,
      metres: to - from,
      seconds: share(edge, to - from) + (edge.kind === 'lift' && from === 0 ? LIFT_WAIT : 0),
    }
    all.push(step)
  }
  const seconds = all.reduce((sum, step) => sum + step.seconds, 0)
  return { steps: foldShort(simplify(all), offLift), pieces, path, metres: pathLength(path), seconds, end }
}

/** A step with the length of the run itself, without any connections folded into it. */
type Counted = Step & { own: number }

/** Counts a short way through as part of the run before it or, straight off a lift, the run after. */
function foldShort(steps: Counted[], offLift: boolean): Step[] {
  const out: Counted[] = []
  steps.forEach((step, i) => {
    const last = out.at(-1)
    const next = steps[i + 1]
    const short = step.kind === 'run' && step.own < WAY_THROUGH
    const justOff = last ? last.kind === 'lift' : offLift
    if (short && justOff && next?.kind === 'run' && !isHarder(step.difficulty, next.difficulty)) {
      steps[i + 1] = { ...next, own: next.own + step.own, metres: next.metres + step.metres, seconds: next.seconds + step.seconds }
      return
    }
    const through = short && !isHarder(step.difficulty, last?.difficulty ?? null)
    const same = last?.name === step.name && last.difficulty === step.difficulty
    if (last?.kind === 'run' && (through || (step.kind === 'run' && same))) {
      last.own += step.own
      last.metres += step.metres
      last.seconds += step.seconds
    } else out.push(step)
  })
  return out.map(({ own: _own, ...step }) => step)
}

/** Joins pieces of the same run, and folds short nameless connections into whatever comes next. */
function simplify(pieces: Step[]): Counted[] {
  const steps: Counted[] = []
  let carried = { metres: 0, seconds: 0 }
  for (const piece of pieces) {
    if (piece.name === null && piece.metres < (piece.difficulty ? MINOR_RUN : MINOR_CONNECTION)) {
      carried = { metres: carried.metres + piece.metres, seconds: carried.seconds + piece.seconds }
      continue
    }
    const last = steps.at(-1)
    const same = last && last.kind === piece.kind && last.name === piece.name && last.difficulty === piece.difficulty
    const into = same ? last : { ...piece, own: 0, metres: 0, seconds: 0 }
    if (!same) steps.push(into)
    into.own += piece.metres
    into.metres += piece.metres + carried.metres
    into.seconds += piece.seconds + carried.seconds
    carried = { metres: 0, seconds: 0 }
  }
  const last = steps.at(-1)
  if (last) {
    last.metres += carried.metres
    last.seconds += carried.seconds
  } else if (carried.metres > 0) steps.push({ kind: 'link', name: null, difficulty: null, own: carried.metres, ...carried })
  return steps
}

/** The bottom of the main lift nearest to a place, and how far off it is, for planning from somewhere with no run near. */
export function nearestLift(graph: Graph, at: LatLon): Spot | null {
  const spots = mainLifts(graph).map((lift): Spot => ({ edge: graph.edges.indexOf(lift), along: 0, away: distance(at, lift.path[0]!) }))
  return spots.sort((a, b) => a.away - b.away)[0] ?? null
}

/**
 * The first main lift someone comes to by skiing on from here, avoiding black runs if
 * that is possible. On a lift, the distance is from where they get off.
 */
export function nextLift(graph: Graph, start: Spot): { lift: Edge; metres: number } | null {
  const lifts = mainLifts(graph)
    .map((lift): Spot => ({ edge: graph.edges.indexOf(lift), along: 0, away: 0 }))
    .filter((spot) => spot.edge !== start.edge)
  const on = graph.edges[start.edge]!
  const riding = on.kind === 'lift' ? on.length - start.along : 0
  for (const hardest of ['intermediate', 'advanced'] as const) {
    const route = findRoute(graph, start, lifts, (edge) => edge.kind !== 'lift' && upTo(hardest)(edge))
    if (route) return { lift: graph.edges[route.end.edge]!, metres: Math.max(0, route.metres - riding) }
  }
  return null
}
