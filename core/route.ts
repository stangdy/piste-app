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
/** A run used for less than this, after another no easier, is just the way through to the next thing. Metres. */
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

export interface Route {
  steps: Step[]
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

/**
 * The best way along the network to any of the goals, or null if there is none. Fewer
 * changes of run come first, unless that takes much longer.
 * Whatever run or lift the skier is already on can be finished, allowed or not.
 */
export function findRoute(graph: Graph, start: Spot, goals: readonly Spot[], allow: (edge: Edge) => boolean): Route | null {
  const { edges } = graph
  // Works edge by edge, not junction by junction, because a change depends on what came before.
  const cost = edges.map(() => Infinity)
  const via: (number | null)[] = edges.map(() => null)
  const entered = edges.map(() => 0)
  const done = new Set<number>()

  const here = edges[start.edge]!
  const starts: Spot[] = [start]
  // A level connection can be left by either end.
  const reverse = edges.findIndex((edge) => edge.line === here.line && edge.kind === here.kind && edge.from === here.to && edge.to === here.from)
  if (reverse >= 0) starts.push({ edge: reverse, along: edges[reverse]!.length - start.along, away: start.away })
  for (const { edge, along } of starts) {
    cost[edge] = share(edges[edge]!, edges[edge]!.length - along)
    entered[edge] = along
  }

  const change = (from: Edge, to: Edge) =>
    to.kind === 'lift' ? LIFT_WAIT : from.kind === 'run' && from.name !== to.name && (to.name ?? to.difficulty) !== null ? CHANGE_OF_RUN : 0

  for (;;) {
    let next = -1
    cost.forEach((seconds, i) => {
      if (!done.has(i) && seconds < (next < 0 ? Infinity : cost[next]!)) next = i
    })
    if (next < 0) break
    done.add(next)
    edges.forEach((edge, i) => {
      if (edge.from !== edges[next]!.to || done.has(i) || !allow(edge)) return
      const seconds = cost[next]! + change(edges[next]!, edge) + edge.time
      if (seconds >= cost[i]!) return
      cost[i] = seconds
      via[i] = next
      entered[i] = 0
    })
  }

  let best: { seconds: number; goal: Spot; from: number; before: number | null } | null = null
  const offer = (seconds: number, goal: Spot, from: number, before: number | null) => {
    if (seconds < (best?.seconds ?? Infinity)) best = { seconds, goal, from, before }
  }
  for (const goal of goals) {
    const edge = edges[goal.edge]!
    for (const from of starts) {
      if (from.edge === goal.edge && from.along <= goal.along) offer(share(edge, goal.along - from.along), goal, from.along, null)
    }
    // Reaching the start of a run is fine even if the run itself is too hard.
    if (goal.along > 0 && !allow(edge)) continue
    edges.forEach((previous, i) => {
      if (previous.to !== edge.from || cost[i] === Infinity) return
      const changing = goal.along > 0 ? change(previous, edge) : 0
      offer(cost[i]! + changing + share(edge, goal.along), goal, 0, i)
    })
  }
  if (!best) return null

  const { goal, from, before } = best as { goal: Spot; from: number; before: number | null }
  const legs: Leg[] = [{ edge: edges[goal.edge]!, from, to: goal.along }]
  for (let i = before; i !== null; i = via[i]!) legs.unshift({ edge: edges[i]!, from: entered[i]!, to: edges[i]!.length })
  return describe(legs.filter((leg) => leg.to > leg.from), goal)
}

function describe(legs: Leg[], end: Spot): Route {
  const path: LatLon[] = []
  const all: Step[] = []
  for (const { edge, from, to } of legs) {
    for (const point of stretch(edge.path, from, to)) {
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
  return { steps: foldShort(simplify(all)), path, metres: pathLength(path), seconds, end }
}

/** Counts a short way through as part of the run before it. */
function foldShort(steps: Step[]): Step[] {
  const out: Step[] = []
  for (const step of steps) {
    const last = out.at(-1)
    const harder = ORDER.indexOf(step.difficulty ?? 'novice') > ORDER.indexOf(last?.difficulty ?? 'novice')
    const through = step.kind === 'run' && step.metres < WAY_THROUGH && !harder
    const same = last?.name === step.name && last.difficulty === step.difficulty
    if (last?.kind === 'run' && (through || (step.kind === 'run' && same))) {
      last.metres += step.metres
      last.seconds += step.seconds
    } else out.push(step)
  }
  return out
}

/** Joins pieces of the same run, and folds short nameless connections into whatever comes next. */
function simplify(pieces: Step[]): Step[] {
  const steps: Step[] = []
  let carried = { metres: 0, seconds: 0 }
  for (const piece of pieces) {
    if (piece.name === null && piece.metres < (piece.difficulty ? MINOR_RUN : MINOR_CONNECTION)) {
      carried = { metres: carried.metres + piece.metres, seconds: carried.seconds + piece.seconds }
      continue
    }
    const last = steps.at(-1)
    const same = last && last.kind === piece.kind && last.name === piece.name && last.difficulty === piece.difficulty
    const into = same ? last : { ...piece, metres: 0, seconds: 0 }
    if (!same) steps.push(into)
    into.metres += piece.metres + carried.metres
    into.seconds += piece.seconds + carried.seconds
    carried = { metres: 0, seconds: 0 }
  }
  const last = steps.at(-1)
  if (last) {
    last.metres += carried.metres
    last.seconds += carried.seconds
  } else if (carried.metres > 0) steps.push({ kind: 'link', name: null, difficulty: null, ...carried })
  return steps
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
