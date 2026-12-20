import type { Difficulty, Edge } from './graph.ts'
import { nearestRuns, type Spot } from './locate.ts'
import type { Place, ResortPack } from './resort.ts'

/** Somewhere the app can guide people to. */
export interface Destination {
  kind: 'lift' | 'run' | 'pin' | Place['kind']
  name: string
  difficulty: Difficulty | null
  /** Any of these will do: the foot of a lift, the top of a run, or the nearest points on a run. */
  goals: Spot[]
}

/** Places further than this from any run are left out. Metres. */
const WALK = 400

/** Everywhere worth going in a resort, in alphabetical order. */
export function destinations({ graph, places }: ResortPack): Destination[] {
  const found = new Map<string, Destination & { height: number }>()
  graph.edges.forEach((edge: Edge, index) => {
    if (edge.kind === 'link' || !edge.name) return
    const key = `${edge.kind}:${edge.name}`
    const height = edge.path[0]!.ele
    // A run mapped in pieces starts at its highest one.
    if ((found.get(key)?.height ?? -Infinity) >= height) return
    found.set(key, { kind: edge.kind, name: edge.name, difficulty: edge.difficulty, goals: [{ edge: index, along: 0, away: 0 }], height })
  })
  for (const { kind, name, at } of places) {
    const goals = nearestRuns(graph, at, WALK)
    if (goals.length === 0) continue
    const key = `${kind}:${name}`
    const same = found.get(key)
    if (same) same.goals.push(...goals)
    else found.set(key, { kind, name, difficulty: null, goals, height: at.ele })
  }
  return [...found.values()]
    .map(({ height: _height, ...destination }) => destination)
    .sort((a, b) => a.name.localeCompare(b.name, 'fr', { numeric: true }))
}
