import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { createFollower, remaining, split, turnAt } from '../../core/follow'
import { destination, pathLength, stretch } from '../../core/geo'
import { locate, type Spot } from '../../core/locate'
import { destinations } from '../../core/places'
import type { ResortPack } from '../../core/resort'
import { findRoute, upTo } from '../../core/route'
import type { Fix, LatLon } from '../../core/types'

const pack: ResortPack = JSON.parse(readFileSync('resorts/sainte-foy/pack.json', 'utf8'))
const { graph } = pack
const fix = (at: LatLon): Fix => ({ ...at, accuracy: 10, altitude: null, course: null, speed: null, time: 0 })
const find = (kind: string, name: string) => destinations(pack).find((d) => d.kind === kind && d.name === name)!
const village = find('lift', 'Grand Plan').goals[0]!
const aiguille = graph.edges.findIndex((edge) => edge.kind === 'lift' && edge.name === 'Aiguille')
const summit: Spot = { edge: aiguille, along: graph.edges[aiguille]!.length, away: 0 }
const home = findRoute(graph, summit, [village], upTo('intermediate'))!
const at = (metres: number) => stretch(home.path, metres, metres + 1)[0]!

describe('following a route', () => {
  it('tracks the whole way down despite wobbly GPS', () => {
    const follow = createFollower(home.path)
    for (let metres = 0; metres < home.metres - 60; metres += 40) {
      const progress = follow(fix(destination(at(metres), 15, metres * 7)))
      expect(progress.state).toBe('on')
      expect(Math.abs(progress.along - metres)).toBeLessThan(60)
    }
    expect(follow(fix(at(home.metres - 5))).state).toBe('arrived')
  })

  it('forgives one stray reading, but not a wrong turn, and finds a new way', () => {
    const follow = createFollower(home.path)
    follow(fix(at(400)))
    const stray = fix(destination(at(440), 300, 90))
    expect(follow(stray).state).toBe('on')
    expect(follow(fix(at(480))).state).toBe('on')

    // Down Crystal Dark instead, which leaves L'Aiguille part-way.
    const wrong = graph.edges.find((edge) => edge.name === 'Natur’ Crystal Dark')!
    const track = [300, 400, 500, 600].map((metres) => fix(stretch(wrong.path, metres, metres + 1)[0]!))
    expect(track.map((reading) => follow(reading).state).at(-1)).toBe('off')
    const here = locate(graph, track.at(-1)!)!
    expect(graph.edges[here.edge]!.name).toBe(wrong.name)
    const again = findRoute(graph, here, [village], upTo('intermediate'))!
    expect(again.steps[0]!.name).toBe(wrong.name)
    expect(again.steps.slice(1).some((step) => step.difficulty === 'advanced')).toBe(false)
  })

  it('splits the route where the skier is, losing nothing', () => {
    const length = pathLength(home.path)
    const total = (paths: LatLon[][]) => paths.reduce((sum, path) => sum + pathLength(path), 0)
    expect(split(home, 0)).toEqual({ done: [], ahead: home.pieces })
    for (let along = 5; along <= length; along += 37) {
      const { done, ahead } = split(home, along)
      expect(total(done) + total(ahead.map((piece) => piece.path))).toBeCloseTo(length, -1)
    }
    expect(split(home, length + 1).ahead).toEqual([])
  })

  it('counts down the steps', () => {
    const [first, second] = home.steps
    const part = remaining(home, first!.metres / 2)
    expect(part.steps[0]!.metres).toBeCloseTo(first!.metres / 2, 0)
    expect(part.seconds).toBeLessThan(home.seconds)
    expect(remaining(home, first!.metres + 5).steps[0]!.name).toBe(second!.name)
    expect(remaining(home, home.metres).steps).toHaveLength(1)
  })
})

describe('destinations', () => {
  it('lists each lift, run and place once, with runs starting at the top', () => {
    const all = destinations(pack)
    expect(new Set(all.map((d) => `${d.kind}:${d.name}`)).size).toBe(all.length)
    expect(all.filter((d) => d.kind === 'lift')).toHaveLength(6)
    const run = find('run', "L'Aiguille").goals[0]!
    expect(graph.edges[run.edge]!.from).toBe(graph.edges[aiguille]!.to)
    expect(find('parking', 'P4').goals.length).toBeGreaterThan(1)
  })

  it('includes the big letters people have their photo taken by, under what they say', () => {
    expect(find('sign', '#Ste FOY').goals.length).toBeGreaterThan(0)
  })

  it('can be reached from the village, unless only by a black run', () => {
    const unreachable = destinations(pack).filter((d) => !findRoute(graph, village, d.goals, upTo('intermediate')))
    expect(unreachable.map((d) => d.name)).toEqual([])
  })
})

it('tells which way the route turns at a junction', () => {
  const start = { lat: 45.58, lon: 6.9 }
  const junction = destination(start, 200, 0)
  const path = (degrees: number) => [start, junction, destination(junction, 200, degrees)]
  expect(turnAt(path(90), 200)).toBe('right')
  expect(turnAt(path(280), 200)).toBe('left')
  expect(turnAt(path(10), 200)).toBe('straight')
  expect(turnAt(path(90), 0)).toBe('straight')
})
