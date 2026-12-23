import type { Difficulty, Edge } from './graph.ts'
import { nearestRuns, type Spot } from './locate.ts'
import type { Place, ResortPack } from './resort.ts'
import { signName } from './signs.ts'
import type { LatLon } from './types.ts'
import { findRoute, startsFrom, type upTo } from './route.ts'

/** Somewhere the app can guide people to. */
export interface Destination {
  kind: 'lift' | 'run' | 'pin' | 'sign' | Place['kind']
  name: string
  difficulty: Difficulty | null
  /** Any of these will do: the foot of a lift, the top of a run, or the nearest points on a run. */
  goals: Spot[]
}

/** Places further than this from any run are left out. Metres. */
const WALK = 400

/** Everywhere worth going in a resort, in alphabetical order. */
export function destinations({ graph, places, signs = [] }: ResortPack): Destination[] {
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
  // The big letters people have their photo taken by.
  for (const sign of signs) {
    const goals = nearestRuns(graph, sign.at, WALK)
    if (goals.length > 0) found.set(`sign:${signName(sign)}`, { kind: 'sign', name: signName(sign), difficulty: null, goals, height: 0 })
  }
  return [...found.values()]
    .map(({ height: _height, ...destination }) => destination)
    .sort((a, b) => a.name.localeCompare(b.name, 'fr', { numeric: true }))
}

/** Where somewhere is on the ground: the place itself, the foot of a lift or the top of a run. */
export function whereIs({ graph, places, signs = [] }: Pick<ResortPack, 'graph' | 'places' | 'signs'>, { kind, name, goals }: Destination): LatLon | null {
  const at =
    places.find((place) => place.kind === kind && place.name === name)?.at ??
    (kind === 'sign' ? signs.find((sign) => signName(sign) === name)?.at : undefined) ??
    (goals[0] && graph.edges[goals[0].edge]?.path[0])
  return at ? { lat: at.lat, lon: at.lon } : null
}

/** Walking in ski boots to somewhere beside a run. Metres per second. */
const WALKING = 1

/** Whichever of these is quickest to get to on runs that are allowed, or null if none can be reached. */
export function quickest({ graph }: Pick<ResortPack, 'graph'>, start: Spot, options: readonly Destination[], allow: ReturnType<typeof upTo>): Destination | null {
  const starts = startsFrom(graph, start, allow)
  let best: { to: Destination; seconds: number } | null = null
  for (const to of options) {
    const route = findRoute(graph, starts, to.goals, allow)
    if (!route) continue
    const seconds = route.seconds + route.end.away / WALKING
    if (!best || seconds < best.seconds) best = { to, seconds }
  }
  return best?.to ?? null
}
