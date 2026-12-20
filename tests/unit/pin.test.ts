import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { destination, distance, stretch } from '../../core/geo'
import { pinChoices } from '../../core/pin'
import { pinHash, readPin, tidyName } from '../../core/pin-link'
import type { ResortPack } from '../../core/resort'
import { findRoute, upTo } from '../../core/route'

const { graph }: ResortPack = JSON.parse(readFileSync('resorts/sainte-foy/pack.json', 'utf8'))
const lift = (name: string) => graph.edges.find((edge) => edge.kind === 'lift' && edge.name === name)!
const village = { edge: graph.edges.indexOf(lift('Grand Plan')), along: 0, away: 0 }
const anyRun = upTo('advanced')

describe('pins', () => {
  it('lands on the run it was dropped beside, and the route ends there', () => {
    const runs = graph.edges.filter((edge) => edge.kind === 'run' && edge.name && edge.length > 60)
    let reached = 0
    for (const run of runs) {
      const middle = stretch(run.path, run.length / 2, run.length / 2 + 1)[0]!
      const choices = pinChoices(graph, destination(middle, 4, 0), 20)
      const choice = choices.find((each) => each.name === run.name)!
      expect(choice, `${run.name}`).toBeDefined()
      expect(distance(choice.at, middle)).toBeLessThan(6)
      const route = findRoute(graph, village, choice.goals, anyRun)
      if (!route) continue
      reached++
      expect(distance(route.path.at(-1)!, choice.at)).toBeLessThan(10)
    }
    expect(reached).toBe(runs.length)
  })

  it('offers both runs where two are close, and only one where they are not', () => {
    const [a, b] = graph.edges.flatMap((edge) => {
      const other = graph.edges.find((next) => edge.kind === 'run' && next.kind === 'run' && edge.name && next.name && next.name !== edge.name && next.from === edge.from)
      return other ? [edge, other] : []
    })
    expect(pinChoices(graph, a!.path[0]!, 20).map((choice) => choice.name)).toEqual(expect.arrayContaining([a!.name, b!.name]))
    const alone = graph.edges.find((edge) => edge.name === 'Plan Bois' && edge.length > 300)!
    expect(pinChoices(graph, stretch(alone.path, 150, 151)[0]!, 5).map((choice) => choice.name)).toEqual(['Plan Bois'])
  })

  it('means the lift when dropped on its station', () => {
    for (const name of ['Arpettaz', 'Aiguille', 'Marquise']) {
      const { path } = lift(name)
      for (const [end, at] of [['bottom', path[0]!], ['top', path.at(-1)!]] as const) {
        const [first] = pinChoices(graph, at, 10)
        expect(first).toMatchObject({ kind: 'lift', name, end })
        const route = findRoute(graph, village, first!.goals, anyRun)!
        expect(distance(route.path.at(-1)!, at)).toBeLessThan(45)
      }
    }
  })

  it('says how far off the run it is, and gives up far from any', () => {
    const lowest = graph.edges.filter((edge) => edge.kind === 'run').flatMap((edge) => edge.path).reduce((a, b) => (b.lat < a.lat ? b : a))
    const [beside] = pinChoices(graph, destination(lowest, 200, 180), 20)
    expect(beside!.away).toBeGreaterThan(150)
    expect(beside!.goals[0]!.away).toBeCloseTo(beside!.away)
    expect(pinChoices(graph, destination(lowest, 900, 180), 20)).toEqual([])
  })
})

describe('pin links', () => {
  const pin = { resort: 'some-resort', name: 'Café & lunch #2', at: { lat: 45.57812, lon: -6.89754 } }

  it('survives a round trip, alone or inside a message', () => {
    expect(readPin(pinHash(pin))).toEqual(pin)
    expect(readPin(`Meet here: https://app.test/${pinHash(pin)} at one`)).toEqual(pin)
    expect(readPin(pinHash({ ...pin, name: null }))).toEqual({ ...pin, name: null })
  })

  it('ignores anything that is not a pin', () => {
    for (const text of ['', '#', 'https://app.test/', '#pin=here&resort=a', '#pin=95,6&resort=a', '#pin=45.5,6.9', '#pin=45.5,6.9,1&resort=a']) {
      expect(readPin(text), text).toBeNull()
    }
  })

  it('keeps names short and on one line', () => {
    expect(tidyName('  Ski\n\tschool \u202e ')).toBe('Ski school')
    expect(tidyName('x'.repeat(99))).toHaveLength(30)
    expect(tidyName(' \n ')).toBeNull()
  })
})
