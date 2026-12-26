import { distance, insidePolygon } from '../core/geo.ts'
import { buildGraph, reachable, type Difficulty, type Line, type Point } from '../core/graph.ts'
import type { Area, Box, LiftStyle, Place, ResortConfig, ResortPack, Road } from '../core/resort.ts'
import { roadsOffRuns } from '../core/roads.ts'
import { placeSign } from '../core/signs.ts'
import type { LatLon } from '../core/types.ts'
import { matchOfficialMap, type OfficialMatch } from './official.ts'
import { liftName } from '../core/names.ts'
import { coordinateKey, positionOf, type OsmElement, type Source } from './source.ts'

const LIFT_TYPES = new Map<string, LiftStyle['type']>([
  ['cable_car', 'tram'], ['gondola', 'cabin'], ['mixed_lift', 'chair'], ['chair_lift', 'chair'],
  ['drag_lift', 'drag'], ['t-bar', 'drag'], ['j-bar', 'drag'], ['platter', 'drag'], ['rope_tow', 'drag'], ['magic_carpet', 'carpet'],
])
/** What each kind of drag lift pulls with. Any other is a T-bar, or near enough. */
const BARS = new Map<string, LiftStyle['bar']>([['platter', 'button'], ['rope_tow', 'rope']])
/** Funiculars are railways, not aerialways, on the map; a lift all the same, mostly in a tunnel. */
const liftType = (tags: Record<string, string>): LiftStyle['type'] | undefined =>
  tags['railway'] === 'funicular' ? 'train' : LIFT_TYPES.get(tags['aerialway'] ?? '')
/** Metres between chairs where the map doesn't say how many people the lift carries, and the limits of belief. */
const USUALLY_APART = 40
const [CLOSEST, FURTHEST] = [8, 400]
const DIFFICULTIES: Record<string, Difficulty> = {
  novice: 'novice', easy: 'easy', intermediate: 'intermediate', advanced: 'advanced', expert: 'advanced', extreme: 'advanced',
}

/** Few toilets have a name of their own. */
const UNNAMED_TOILETS = 'Toilets'

export interface PackResult {
  pack: ResortPack
  /** Worth a look, but safe to ship. */
  warnings: string[]
  /** Any of these blocks a release. */
  problems: string[]
}

export function buildPack(config: ResortConfig, source: Source, terrain: Box, official: OfficialMatch | null, roads: Road[] = []): PackResult {
  const boundary = source.elements.find((e) => e.type === 'way' && e.id === config.boundaryWay)?.geometry
  if (!boundary) throw new Error(`boundary way ${config.boundaryWay} is missing from the map data`)

  const withHeight = (p: LatLon): Point => {
    const ele = source.heights[coordinateKey(p)]
    if (ele === undefined) throw new Error(`no height for ${coordinateKey(p)}`)
    return { lat: p.lat, lon: p.lon, ele }
  }

  const belongs = resortLines(source.elements, boundary, config.bbox)
  for (const id of config.include ?? []) belongs.add(id)
  for (const id of config.leaveOut ?? []) belongs.delete(id)
  const corrected = new Map((config.corrections ?? []).flatMap(({ ways, ...right }) => ways.map((id) => [id, right] as const)))
  const unused = new Set(corrected.keys())
  const lines: Line[] = []
  const areas: Area[] = []
  for (const e of source.elements) {
    const tags = e.tags ?? {}
    if (e.type !== 'way' || !e.geometry || !e.nodes) continue
    if (!belongs.has(e.id) || !openInWinter(tags)) continue

    const isLift = liftType(tags) !== undefined
    const pisteType = tags['piste:type']
    if (!isLift && pisteType !== 'downhill' && pisteType !== 'connection') continue

    const right = corrected.get(e.id)
    unused.delete(e.id)
    const raw = right?.name ?? nameOf(e)
    const name = isLift && raw ? liftName(raw) : raw
    const difficulty = isLift ? null : (right?.difficulty ?? DIFFICULTIES[tags['piste:difficulty'] ?? ''] ?? null)
    if (tags['area'] === 'yes') {
      areas.push({ name, difficulty, ring: e.geometry })
      continue
    }
    const minutes = Number(tags['aerialway:duration'])
    lines.push({
      id: e.id,
      kind: isLift ? 'lift' : 'run',
      name,
      difficulty,
      bothWays: pisteType === 'connection',
      duration: isLift && minutes > 0 ? Math.round(minutes * 60) : null,
      points: e.geometry.map(withHeight),
      nodeIds: e.nodes,
    })
  }

  // Connections the map misses, from the resort's settings: short paths both ways between two map nodes.
  const nodeAt = new Map<number, LatLon>()
  for (const e of source.elements) e.nodes?.forEach((node, i) => e.geometry?.[i] && nodeAt.set(node, e.geometry[i]!))
  const linkProblems = [...unused].map((id) => `way ${id} has a correction, but is not on the map`)
  ;(config.links ?? []).forEach(({ nodes }, i) => {
    const ends = nodes.map((node) => nodeAt.get(node))
    if (ends.some((end) => !end)) return linkProblems.push(`link ${i + 1} names a map node that is not in the data`)
    lines.push({ id: -(i + 1), kind: 'run', name: null, difficulty: null, bothWays: true, duration: null, points: ends.map((end) => withHeight(end!)), nodeIds: [...nodes] })
  })

  const { graph, warnings } = buildGraph(lines, config.joinDistance)
  const problems = [...linkProblems, ...check(config, lines, graph)]

  const places = source.elements.flatMap((e): Place[] => {
    const kind = placeKind(e)
    const at = positionOf(e)
    if (!kind || !at) return []
    // Summits and passes name the mountains around the ski area too, as far as the map goes.
    const [south, west, north, east] = terrain
    const named = kind === 'peak' || kind === 'col'
    if (named ? !(at.lat >= south && at.lat <= north && at.lon >= west && at.lon <= east) : !insidePolygon(at, boundary)) return []
    return [{ kind, name: e.tags!['name'] ?? UNNAMED_TOILETS, at: withHeight(at) }]
  })

  // The same place is often mapped twice, as a point and as its building: keep the first.
  const SAME_PLACE = 100
  for (let i = places.length - 1; i > 0; i--) {
    const { kind, name, at } = places[i]!
    if (places.slice(0, i).some((other) => other.kind === kind && other.name === name && distance(other.at, at) < SAME_PLACE)) places.splice(i, 1)
  }

  for (const name of config.toiletsAtLifts) {
    const lift = graph.edges.find((edge) => edge.kind === 'lift' && edge.name === name)
    if (lift) places.push({ kind: 'toilets', name: `Toilets at ${name}`, at: lift.path[0]! })
    else problems.push(`toilets are listed at "${name}", which is not a lift`)
  }

  const webcams = config.webcams.flatMap(({ at, ...camera }) => {
    const lift = graph.edges.find((edge) => edge.kind === 'lift' && edge.name === at.lift)
    if (!lift) {
      problems.push(`the webcam "${camera.name}" is at "${at.lift}", which is not a lift`)
      return []
    }
    return [{ ...camera, at: at.end === 'bottom' ? lift.path[0]! : lift.path.at(-1)! }]
  })
  const signs = (config.signs ?? []).flatMap((sign) => {
    const placed = placeSign(sign, (name, end) => {
      const lift = graph.edges.find((edge) => edge.kind === 'lift' && edge.name === name)
      return lift ? (end === 'bottom' ? lift.path[0]! : lift.path.at(-1)!) : null
    })
    if (!placed) problems.push(`a sign is placed by "${'lift' in sign.place ? sign.place.lift : ''}", which is not a lift`)
    return placed ? [placed] : []
  })
  for (const season of config.liftHours ?? []) {
    for (const name of Object.keys(season.lifts)) {
      if (!graph.edges.some((edge) => edge.kind === 'lift' && edge.name === name)) problems.push(`lift hours are given for "${name}", which is not a lift`)
    }
  }

  return {
    pack: {
      id: config.id,
      name: config.name,
      bbox: config.bbox,
      terrain,
      mapDate: source.mapDate,
      ignDate: config.ignDate,
      attribution: ['© OpenStreetMap contributors (ODbL)', roads.length ? 'Heights and roads © IGN' : 'Heights © IGN'],
      baseMaps: config.baseMaps,
      liftAliases: config.lifts,
      boundary,
      areas,
      places,
      emergency: config.emergency,
      timeZone: config.timeZone,
      liftHours: config.liftHours,
      liftFeed: config.liftFeed,
      webcams,
      liftStyles: liftStyles(source.elements, graph),
      official: official && matchOfficialMap(official, graph),
      graph,
      // Many roads open to cars in summer are pistes in winter: no traffic down those.
      roads: roadsOffRuns(roads, graph.edges.filter((edge) => edge.kind === 'run').map((edge) => edge.path)),
      signs,
    },
    warnings,
    problems,
  }
}

/**
 * Lifts and runs of this resort. Runs may stray over the boundary, so one that
 * lies outside still counts if it continues a run of the same name from inside.
 */
function resortLines(elements: OsmElement[], boundary: LatLon[], [south, west, north, east]: Box): Set<number> {
  const ways = elements.filter((e) => e.type === 'way' && e.geometry && e.nodes && (e.tags?.['piste:type'] || e.tags?.['aerialway'] || e.tags?.['railway'] === 'funicular'))
  // A ski area mapped together with its neighbour is cut down to the resort's box.
  const inBox = ({ lat, lon }: LatLon) => lat >= south && lat <= north && lon >= west && lon <= east
  const middle = (e: OsmElement) => e.geometry![e.geometry!.length >> 1]!
  const inside = ways.filter((e) => insidePolygon(middle(e), boundary) && inBox(middle(e)))
  const belongs = new Set(inside.map((e) => e.id))
  const queue = [...inside]
  for (const known of queue) {
    const name = nameOf(known)
    if (!name) continue
    const nodes = new Set(known.nodes)
    for (const e of ways) {
      if (belongs.has(e.id) || nameOf(e) !== name || !inBox(middle(e)) || !e.nodes!.some((node) => nodes.has(node))) continue
      belongs.add(e.id)
      queue.push(e)
    }
  }
  return belongs
}

/**
 * Off-piste ways, and lifts and runs that are shut in winter, are left out altogether: nobody
 * should be sent down one, and with no difficulty of their own nothing would warn of them.
 */
export const openInWinter = (tags: Record<string, string>): boolean =>
  tags['piste:difficulty'] !== 'freeride' && tags['patrolled'] !== 'no' && tags['disused'] !== 'yes' && tags['seasonal:winter'] !== 'no'

function liftStyles(elements: OsmElement[], graph: ResortPack['graph']): Record<string, LiftStyle> {
  return Object.fromEntries(
    graph.edges.filter((edge) => edge.kind === 'lift' && edge.name).map((edge): [string, LiftStyle] => {
      const tags = elements.find((e) => e.id === edge.line)?.tags ?? {}
      const [people, seats] = [Number(tags['aerialway:capacity']), Number(tags['aerialway:occupancy'])]
      const apart = people > 0 && seats > 0 ? ((edge.length / edge.time) * 3600 * seats) / people : USUALLY_APART
      return [edge.name!, {
        type: liftType(tags) ?? 'chair',
        bubble: tags['aerialway:bubble'] === 'yes',
        ...(liftType(tags) === 'drag' ? { bar: BARS.get(tags['aerialway'] ?? '') ?? 'T' } : {}),
        ...(tags['tunnel'] === 'yes' || Number(tags['layer']) < 0 ? { underground: true } : {}),
        apart: Math.round(Math.max(CLOSEST, Math.min(FURTHEST, apart))),
      }]
    }),
  )
}

const nameOf = ({ tags = {} }: OsmElement) => tags['piste:name'] ?? tags['name'] ?? null

function check(config: ResortConfig, lines: Line[], graph: ResortPack['graph']): string[] {
  const problems: string[] = []
  const found = lines.filter((line) => line.kind === 'lift').map((line) => line.name)
  for (const name of Object.keys(config.lifts)) if (!found.includes(name)) problems.push(`lift "${name}" is not on the map`)
  for (const name of found) if (!name || !(name in config.lifts)) problems.push(`lift "${name}" is not in resort.json`)

  // Nobody should be stranded: every lift must be reachable from the top of every other,
  // except those in a beginners' area of their own.
  const alone = new Set(config.standalone ?? [])
  for (const name of alone) if (!found.includes(name)) problems.push(`"${name}" is listed as standalone, but is not a lift`)
  const lifts = graph.edges.filter((edge) => edge.kind === 'lift' && !alone.has(edge.name ?? ''))
  for (const from of lifts) {
    const nodes = reachable(graph, from.to)
    for (const to of lifts) {
      if (!nodes.has(to.from)) problems.push(`no way from the top of ${from.name} to the bottom of ${to.name}`)
    }
  }
  return problems
}

function placeKind({ tags = {} }: OsmElement): Place['kind'] | null {
  if (tags['amenity'] === 'toilets') return 'toilets'
  if (!tags['name']) return null
  if (tags['natural'] === 'peak') return 'peak'
  if (tags['natural'] === 'saddle') return 'col'
  if (tags['amenity'] === 'restaurant') return 'restaurant'
  if (tags['amenity'] === 'parking') return 'parking'
  if (tags['place']) return 'settlement'
  return null
}

/** Compact, stable JSON: about 10 cm for positions and heights. */
export function serialise(pack: ResortPack): string {
  const places: Record<string, number> = { lat: 6, lon: 6, ele: 1, length: 1, rise: 1, time: 0, reads: 1, wide: 2 }
  return (
    JSON.stringify(pack, (key, value) =>
      typeof value === 'number' && key in places ? Number(value.toFixed(places[key])) : value,
    ) + '\n'
  )
}
