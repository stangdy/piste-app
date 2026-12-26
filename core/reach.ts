import type { Difficulty, Graph } from './graph.ts'
import type { Destination } from './places.ts'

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

/** A run harder than they ski, or a lift that leads only to such runs. `beyond` is from `liftsBeyond`. */
export function outOfReach({ graph }: { graph: Graph }, { kind, difficulty, goals }: Destination, hardest: Difficulty, beyond: ReadonlySet<number>): boolean {
  if (kind === 'run') return tooHard(difficulty, hardest)
  return kind === 'lift' && goals.length > 0 && goals.every(({ edge }) => beyond.has(graph.edges[edge]!.line ?? -1))
}
