import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { bearing, destination, distance, pathLength, stretch } from '../../core/geo'
import type { Edge } from '../../core/graph'
import { locate, nearestRuns, type Spot } from '../../core/locate'
import { destinations, quickest, whereIs } from '../../core/places'
import type { ResortPack } from '../../core/resort'
import { findRoute, nearestLift, nextLift, startsFrom, upTo } from '../../core/route'
import type { Fix, LatLon } from '../../core/types'

const pack: ResortPack = JSON.parse(readFileSync('resorts/sainte-foy/pack.json', 'utf8'))
const { graph } = pack
const index = (kind: Edge['kind'], name: string) => graph.edges.findIndex((edge) => edge.kind === kind && edge.name === name)
const start = (kind: Edge['kind'], name: string): Spot => ({ edge: index(kind, name), along: 0, away: 0 })
const top = (name: string): Spot => {
  const edge = index('lift', name)
  return { edge, along: graph.edges[edge]!.length, away: 0 }
}
const fix = (at: LatLon, course: number | null = null, speed = 0): Fix => ({ ...at, accuracy: 8, altitude: null, course, speed, time: 0 })
const names = (route: ReturnType<typeof findRoute>) => route!.steps.map((step) => step.name)

it('cuts a stretch out of a path', () => {
  const path = [0, 100, 200, 300].map((metres) => destination({ lat: 45.5, lon: 6.9 }, metres, 90))
  const part = stretch(path, 50, 250)
  expect(part).toHaveLength(4)
  expect(pathLength(part)).toBeCloseTo(200, 0)
  expect(distance(path[0]!, part[0]!)).toBeCloseTo(50, 0)
  expect(bearing(path[0]!, path[1]!)).toBeCloseTo(90, 1)
})

describe('locating', () => {
  it('knows every run from a point on it, when skiing down it', () => {
    let wrong = 0
    const runs = graph.edges.filter((edge) => edge.kind === 'run' && edge.name && edge.length > 60)
    for (const edge of runs) {
      const [a, b] = stretch(edge.path, edge.length / 2 - 1, edge.length / 2 + 1) as [LatLon, LatLon]
      const spot = locate(graph, fix(a, bearing(a, b), 8))!
      if (graph.edges[spot.edge]!.name !== edge.name) wrong++
    }
    expect(wrong).toBeLessThanOrEqual(1)
  })

  it('tells riding a lift from skiing under it', () => {
    const lift = graph.edges[index('lift', 'Marquise')]!
    const [a, b] = stretch(lift.path, 800, 810) as [LatLon, LatLon]
    expect(graph.edges[locate(graph, fix(a, bearing(a, b), 4))!.edge]!.name).toBe('Marquise')
  })

  it('stays on the same run when readings wobble, and gives up far from any', () => {
    const run = index('run', 'Plan Bois')
    const { path, length } = graph.edges[run]!
    const middle = stretch(path, length / 2, length / 2 + 1)[0]!
    const first = locate(graph, fix(middle))
    expect(graph.edges[locate(graph, fix(destination(middle, 15, 0)), first)!.edge]!.name).toBe('Plan Bois')
    expect(locate(graph, fix({ lat: 45.55, lon: 6.95 }))).toBeNull()
  })
})

describe('routes', () => {
  const village = start('lift', 'Grand Plan')

  it('never sets off down a harder run than asked for, whichever one GPS picks at the top of a lift', () => {
    for (const lift of ['Aiguille', 'Arpettaz', 'Marquise', 'Grand Plan']) {
      const { to, path } = graph.edges[index('lift', lift)]!
      for (const [edge, { from }] of graph.edges.entries()) {
        if (from !== to) continue
        for (const limit of ['easy', 'intermediate'] as const) {
          const allow = upTo(limit)
          const route = findRoute(graph, startsFrom(graph, { edge, along: 10, away: 5 }, allow), [village], allow)
          expect(route?.steps.every((step) => step.difficulty !== 'advanced' && (limit !== 'easy' || step.difficulty !== 'intermediate')) ?? true).toBe(true)
          if (limit === 'intermediate') expect(distance(route!.path[0]!, path.at(-1)!)).toBeLessThan(30)
        }
      }
    }
  })

  it('lets someone finish a hard run they are well into', () => {
    const edge = graph.edges.findIndex(({ difficulty, length }) => difficulty === 'advanced' && length > 200)
    const spot = { edge, along: 120, away: 0 }
    expect(startsFrom(graph, spot, upTo('easy'))).toEqual([spot])
    expect(findRoute(graph, startsFrom(graph, spot, upTo('intermediate')), [village], upTo('intermediate'))!.steps[0]!.difficulty).toBe('advanced')
  })

  it('goes from the village to the top of Aiguille by its three lifts', () => {
    const route = findRoute(graph, village, [top('Aiguille')], upTo('intermediate'))!
    expect(route.steps.filter((step) => step.kind === 'lift').map((step) => step.name)).toEqual(['Grand Plan', 'Arpettaz', 'Aiguille'])
    expect(route.steps.some((step) => step.difficulty === 'advanced')).toBe(false)
    expect(route.seconds / 60).toBeGreaterThan(20)
    expect(route.seconds / 60).toBeLessThan(60)
  })

  it('comes back down on blue and red without a lift', () => {
    const route = findRoute(graph, top('Aiguille'), [village], upTo('intermediate'))!
    expect(route.steps.every((step) => step.kind === 'run' && step.difficulty !== 'advanced')).toBe(true)
    expect(distance(route.path.at(-1)!, graph.edges[village.edge]!.path[0]!)).toBeLessThan(5)
  })

  it('stays within the colour asked for, and says when it cannot', () => {
    for (const hardest of ['easy', 'intermediate', 'advanced'] as const) {
      for (let edge = 0; edge < graph.edges.length; edge++) {
        const route = findRoute(graph, village, [{ edge, along: 0, away: 0 }], upTo(hardest))
        expect(route?.steps.every((step) => upTo(hardest)({ difficulty: step.difficulty } as Edge)) ?? true).toBe(true)
      }
    }
    expect(findRoute(graph, top('Aiguille'), [village], upTo('easy'))).toBeNull()
  })

  it('never jumps: each route is one unbroken line', () => {
    for (let edge = 0; edge < graph.edges.length; edge += 3) {
      const route = findRoute(graph, village, [{ edge, along: graph.edges[edge]!.length / 2, away: 0 }], () => true)
      if (!route) continue
      for (let i = 1; i < route.path.length; i++) expect(distance(route.path[i - 1]!, route.path[i]!)).toBeLessThan(900)
      expect(route.steps.reduce((sum, step) => sum + step.metres, 0) / route.metres).toBeCloseTo(1, 1)
    }
  })

  it('goes straight down the run the skier is already on', () => {
    const edge = index('run', 'Plan Bois')
    const route = findRoute(graph, { edge, along: 100, away: 0 }, [{ edge, along: 400, away: 0 }], upTo('easy'))!
    expect(route.metres).toBeCloseTo(300, 0)
    expect(names(route)).toEqual(['Plan Bois'])
  })

  it('finds the nearest lift to a place with no run near', () => {
    const [south, west] = pack.bbox
    const corner = { lat: south, lon: west }
    const { edge, along, away } = nearestLift(graph, corner)!
    expect([graph.edges[edge]!.kind, along]).toEqual(['lift', 0])
    expect(away).toBeCloseTo(distance(corner, graph.edges[edge]!.path[0]!), 0)
    expect(nearestLift(graph, graph.edges[index('lift', 'Arpettaz')]!.path[0]!)).toMatchObject({ edge: index('lift', 'Arpettaz'), away: 0 })
  })

  it('finds the next lift down the hill', () => {
    expect(nextLift(graph, start('run', "L'Arpettaz"))!.lift.name).toBe('Aiguille')
    const half = { ...start('lift', 'Arpettaz'), along: 400 }
    expect(nextLift(graph, half)!.lift.name).toBe('Aiguille')
    expect(nextLift(graph, half)!.metres).toBeCloseTo(nextLift(graph, top('Arpettaz'))!.metres, 0)
    expect(nextLift(graph, half)!.metres).toBeLessThan(400)
  })

  it('keeps to one run from a lift when that gets there, even if mixing runs is quicker', () => {
    expect(names(findRoute(graph, top('Marquise'), [start('lift', 'Marquise')], upTo('advanced')))).toEqual(['Grand Soliet'])
    expect(names(findRoute(graph, top('Aiguille'), [village], upTo('intermediate')))).toEqual(["L'Aiguille", "L'Arpettaz", 'Les Charmettes'])
  })

  it('takes La Chapelle from the top of Arpettaz, though its first metres are mapped as Les Combes', () => {
    const route = findRoute(graph, top('Arpettaz'), [start('run', 'Crêt Serru du Haut')], upTo('intermediate'))!
    expect(route.steps[0]!.name).toBe('La Chapelle')
    expect(names(route)).not.toContain("L'Arpettaz")
    expect(names(findRoute(graph, top('Arpettaz'), [start('run', 'Crêt Serru du Bas')], upTo('intermediate')))).toEqual(['La Chapelle'])
  })

  it('does not list a few metres of another run before a lift', () => {
    const route = findRoute(graph, top('Arpettaz'), [start('lift', 'Aiguille')], upTo('intermediate'))!
    expect(names(route)).toEqual(["L'Arpettaz"])
    expect(route.steps[0]!.metres).toBeCloseTo(route.metres, -1)
  })

  it('always mentions a piece that is harder than the run before it', () => {
    for (const from of ['Grand Plan', 'Arpettaz', 'Aiguille', 'Marquise']) {
      for (let edge = 0; edge < graph.edges.length; edge++) {
        const goal = { edge, along: graph.edges[edge]!.length, away: 0 }
        const route = findRoute(graph, top(from), [goal], () => true)
        if (!route || graph.edges[edge]!.difficulty !== 'advanced') continue
        expect(route.steps.some((step) => step.difficulty === 'advanced')).toBe(true)
      }
    }
  })

  it('can reach the places to eat and the car parks from the village', () => {
    // Summits away from the runs only name the mountains: they are not places to ski to.
    for (const { kind, name, at } of pack.places.filter(({ kind }) => kind !== 'peak')) {
      const goals = nearestRuns(graph, at, 400)
      expect(goals, name).not.toEqual([])
      if (kind !== 'col') expect(findRoute(graph, village, goals, upTo('intermediate')), name).not.toBeNull()
    }
    expect(pack.places.filter(({ kind }) => kind === 'peak').length).toBeGreaterThan(0)
  })

  it('knows where anywhere listed is, to share it', () => {
    for (const to of destinations(pack)) {
      const at = whereIs(pack, to)!
      const place = pack.places.find(({ kind, name }) => kind === to.kind && name === to.name)
      const start = place?.at ?? graph.edges[to.goals[0]!.edge]!.path[0]!
      if (to.kind !== 'sign') expect(at).toEqual({ lat: start.lat, lon: start.lon })
    }
    expect(whereIs(pack, { kind: 'restaurant', name: 'Nowhere', difficulty: null, goals: [] })).toBeNull()
  })

  it('finds the quickest place of a kind, counting the walk from the run', () => {
    const options = destinations(pack).filter((to) => to.kind === 'restaurant')
    const seconds = (to: (typeof options)[number], start: Spot) => {
      const route = findRoute(graph, startsFrom(graph, start, upTo('intermediate')), to.goals, upTo('intermediate'))
      return route ? route.seconds + route.end.away : Infinity
    }
    for (let edge = 0; edge < graph.edges.length; edge += 7) {
      const start = { edge, along: 0, away: 0 }
      const best = quickest(pack, start, options, upTo('intermediate'))
      const times = options.map((to) => seconds(to, start))
      if (!best) expect(Math.min(...times)).toBe(Infinity)
      else expect(seconds(best, start)).toBe(Math.min(...times))
    }
    expect(quickest(pack, { edge: 0, along: 0, away: 0 }, [], () => true)).toBeNull()
  })
})
