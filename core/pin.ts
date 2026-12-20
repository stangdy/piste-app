import { nearestOnPath, pathLength } from './geo.ts'
import type { Difficulty, Edge, Graph } from './graph.ts'
import type { Spot } from './locate.ts'
import type { LatLon } from './types.ts'

/** Pins further than this from every run get no route. Metres. */
const TOO_FAR = 500
/** People aiming at a lift station mean the lift, though runs pass beside it. Metres. */
const STATION = 20
/** Pieces of one run meet end to end, so more than one can be nearest. Metres. */
const SAME_SPOT = 5
const MOST_CHOICES = 3

/** A place on a run, or one end of a lift, that a pin could mean. */
export interface PinChoice {
  kind: 'run' | 'lift'
  name: string | null
  difficulty: Difficulty | null
  /** Which end of the lift. */
  end: 'bottom' | 'top' | null
  at: LatLon
  /** Metres from the pin. */
  away: number
  goals: Spot[]
}

/** Where a lift can be got on or off, as places the route finder can end at. */
function stations({ edges }: Graph, lift: Edge, index: number): Pick<PinChoice, 'end' | 'at' | 'goals'>[] {
  const leaving = edges.flatMap((edge, i): Spot[] => (edge.from === lift.to ? [{ edge: i, along: 0, away: 0 }] : []))
  return [
    { end: 'bottom', at: lift.path[0]!, goals: [{ edge: index, along: 0, away: 0 }] },
    { end: 'top', at: lift.path.at(-1)!, goals: [{ edge: index, along: lift.length, away: 0 }, ...leaving] },
  ]
}

/**
 * What a pin at this place could mean, the likeliest first. `reach` is how far the
 * finger could have missed by, in metres. Empty if no run or lift station is near.
 */
export function pinChoices(graph: Graph, place: LatLon, reach: number): PinChoice[] {
  const found = new Map<string, PinChoice & { score: number }>()
  const offer = (key: string, choice: PinChoice, score: number) => {
    const same = found.get(key)
    if (!same || choice.away < same.away) {
      const others = same?.goals.filter((goal) => goal.away < choice.away + SAME_SPOT) ?? []
      found.set(key, { ...choice, goals: [...choice.goals, ...others], score })
    } else if (choice.away < same.away + SAME_SPOT) same.goals.push(...choice.goals)
  }
  graph.edges.forEach((edge, index) => {
    const { kind, name, difficulty } = edge
    if (kind === 'run') {
      const near = nearestOnPath(place, edge.path)!
      if (near.distance > TOO_FAR) return
      const along = Math.min(edge.length, pathLength([...edge.path.slice(0, near.segment + 1), near.point]))
      const goals = [{ edge: index, along, away: near.distance }]
      offer(`run ${name ?? edge.line}`, { kind, name, difficulty, end: null, at: near.point, away: near.distance, goals }, near.distance)
    } else if (kind === 'lift') {
      for (const station of stations(graph, edge, index)) {
        const away = nearestOnPath(place, [station.at, station.at])!.distance
        // A station is only meant when the pin is right on it.
        if (away > Math.max(reach, STATION)) continue
        const goals = station.goals.map((goal) => ({ ...goal, away }))
        offer(`${station.end} ${name ?? edge.line}`, { kind, name, difficulty, ...station, away, goals }, away - STATION)
      }
    }
  })
  const choices = [...found.values()].sort((a, b) => a.score - b.score)
  const closest = choices[0]
  if (!closest) return []
  return choices
    .filter((choice) => choice === closest || choice.away <= Math.max(closest.away, 0) + reach)
    .slice(0, MOST_CHOICES)
    .map(({ score: _score, ...choice }) => choice)
}
