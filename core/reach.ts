import type { Difficulty, Edge, Graph } from './graph.ts'
import { distance } from './geo.ts'
import { nearestRuns } from './locate.ts'
import { whereIs, type Destination } from './places.ts'
import type { ResortPack } from './resort.ts'
import { mainLifts } from './route.ts'

/** Easiest first. */
export const RANK: Record<Difficulty, number> = { novice: 0, easy: 1, intermediate: 2, advanced: 3 }

/** Harder than the hardest they'll ski. Ungraded runs count as fine: nothing says otherwise. */
export const tooHard = (difficulty: Difficulty | null, hardest: Difficulty) => difficulty !== null && RANK[difficulty] > RANK[hardest]

/**
 * The lines of lifts that lead only to runs harder than they ski: from the top there is no way
 * on, by runs they'll ski, connecting paths or more lifts, to any run they'll ski. One that
 * leads to no runs at all, such as a lift between two parts of a village, is not among them.
 */
export function liftsBeyond(graph: Graph, hardest: Difficulty): Set<number> {
  const out = new Map<number, number[]>()
  graph.edges.forEach((edge, i) => out.set(edge.from, [...(out.get(edge.from) ?? []), i]))
  const beyond = new Set<number>()
  for (const lift of graph.edges) {
    if (lift.kind !== 'lift' || lift.line === null) continue
    const reached = new Set([lift.to])
    const queue = [lift.to]
    let fine = false
    let harder = false
    while (queue.length && !fine) {
      for (const i of out.get(queue.shift()!) ?? []) {
        const edge = graph.edges[i]!
        if (edge.kind === 'run') {
          if (tooHard(edge.difficulty, hardest)) {
            harder = true
            continue
          }
          fine = true
          break
        }
        if (!reached.has(edge.to)) {
          reached.add(edge.to)
          queue.push(edge.to)
        }
      }
    }
    if (!fine && harder) beyond.add(lift.line)
  }
  return beyond
}

/** Runs and lifts that begin this close to a car park can be walked to. Metres. */
const FROM_CAR = 400
/** Anywhere this close to a car park is in a village, whatever the runs beside it. Metres. */
const IN_VILLAGE = 500
/** This close to where a run begins, they are at its top. Metres. */
const AT_THE_TOP = 50

/**
 * The places, such as restaurants and toilets, that can only be got to by runs harder than they ski.
 * Counted from the car parks and the lowest main lift, not from villages: some are hamlets up the mountain.
 * One that can't be got to at any level is not among them, as harder runs are not why.
 */
export function placesBeyond(pack: Pick<ResortPack, 'graph' | 'places' | 'signs'>, all: readonly Destination[], hardest: Difficulty): Set<Destination> {
  const { graph, places } = pack
  const parks = places.filter(({ kind }) => kind === 'parking').map(({ at }) => at)
  const reachedBy = (level: Difficulty) => {
    const beyond = liftsBeyond(graph, level)
    const fine = (edge: Edge) => (edge.kind === 'run' ? !tooHard(edge.difficulty, level) : edge.kind !== 'lift' || !beyond.has(edge.line ?? -1))
    const out = new Map<number, Edge[]>()
    for (const edge of graph.edges) out.set(edge.from, [...(out.get(edge.from) ?? []), edge])
    const reached = new Set<number>()
    const queue: number[] = []
    const add = (node: number) => {
      if (reached.has(node)) return
      reached.add(node)
      queue.push(node)
    }
    for (const edge of graph.edges) if (parks.some((park) => distance(park, edge.path[0]!) <= FROM_CAR)) add(edge.from)
    // Part of the way down a run that passes a car park.
    for (const park of parks) for (const { edge } of nearestRuns(graph, park, FROM_CAR)) if (fine(graph.edges[edge]!)) add(graph.edges[edge]!.to)
    const lifts = mainLifts(graph)
    if (lifts.length > 0) add(lifts.reduce((a, b) => (b.path[0]!.ele < a.path[0]!.ele ? b : a)).from)
    while (queue.length) for (const edge of out.get(queue.shift()!) ?? []) if (fine(edge)) add(edge.to)
    return ({ goals }: Destination) => goals.some(({ edge, along }) => reached.has(graph.edges[edge]!.from) && (along <= AT_THE_TOP || fine(graph.edges[edge]!)))
  }
  const now = reachedBy(hardest)
  const ever = reachedBy('advanced')
  return new Set(
    all.filter((to) => {
      if (to.kind === 'run' || to.kind === 'lift' || to.kind === 'parking' || now(to) || !ever(to)) return false
      const at = whereIs(pack, to)
      return !at || !parks.some((park) => distance(park, at) <= IN_VILLAGE)
    }),
  )
}

/** A run harder than they ski, or a lift that leads only to such runs. `beyond` is from `liftsBeyond`. */
export function outOfReach({ graph }: { graph: Graph }, { kind, difficulty, goals }: Destination, hardest: Difficulty, beyond: ReadonlySet<number>): boolean {
  if (kind === 'run') return tooHard(difficulty, hardest)
  return kind === 'lift' && goals.length > 0 && goals.every(({ edge }) => beyond.has(graph.edges[edge]!.line ?? -1))
}
