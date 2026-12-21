import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { reachable, type Difficulty, type Edge } from '../../core/graph'
import type { ResortPack } from '../../core/resort'
import { buildPack, serialise } from '../../pipeline/pack'

const read = (name: string) => readFileSync(`resorts/sainte-foy/${name}`, 'utf8')
const pack: ResortPack = JSON.parse(read('pack.json'))
const { graph } = pack

function lift(name: string): Edge {
  const found = graph.edges.filter((edge) => edge.kind === 'lift' && edge.name === name)
  expect(found).toHaveLength(1)
  return found[0]!
}
/**
 * Lifts and links are always allowed; runs only in the given colours.
 * Runs without a colour are the short level connections between lifts and runs.
 */
const only = (...allowed: Difficulty[]) => (edge: Edge) => !edge.difficulty || allowed.includes(edge.difficulty)

it('matches its source data', () => {
  const { pack: rebuilt, problems } = buildPack(JSON.parse(read('resort.json')), JSON.parse(read('source.json')), JSON.parse(read('terrain.json')).bounds, JSON.parse(read('official-map.json')), JSON.parse(read('roads.json')).roads)
  expect(problems).toEqual([])
  expect(serialise(rebuilt) === read('pack.json'), 'run: npm run pack sainte-foy').toBe(true)
})

it('has a colour for every run except level connections', () => {
  const ungraded = graph.edges.filter((edge) => edge.kind === 'run' && !edge.difficulty)
  expect(ungraded.every((edge) => Math.abs(edge.rise) < 15)).toBe(true)
})

it('leaves out the neighbouring resorts', () => {
  const names = graph.edges.map((edge) => edge.name)
  expect(names).not.toContain('Petit Bois')
  expect(names).not.toContain('Villaroger')
  expect(names).not.toContain('Aiguille Rouge')
})

it('has believable lift heights', () => {
  expect(lift('Grand Plan').path[0]!.ele).toBeGreaterThan(1500)
  expect(lift('Grand Plan').path[0]!.ele).toBeLessThan(1560)
  expect(lift('Aiguille').path.at(-1)!.ele).toBeGreaterThan(2600)
  expect(lift('Aiguille').path.at(-1)!.ele).toBeLessThan(2640)
})

it('keeps runs that cross the resort boundary in one piece', () => {
  const planBois = graph.edges.find((edge) => edge.name === 'Plan Bois')!
  const home = reachable(graph, planBois.from, (edge) => edge.name === 'Plan Bois' || edge.kind === 'link')
  expect(home.has(lift('Grand Plan').from) || [...home].some((node) => graph.nodes[node]!.ele < 1530)).toBe(true)
})

describe('getting around', () => {
  const village = lift('Grand Plan').from
  const summit = lift('Aiguille').to

  it('goes from the village to the top of Aiguille without a black run', () => {
    expect(reachable(graph, village, only('novice', 'easy', 'intermediate')).has(summit)).toBe(true)
  })

  it('comes back down from the top of Aiguille on blue and red runs, without riding a lift', () => {
    const colours = only('easy', 'intermediate')
    expect(reachable(graph, summit, (edge) => edge.kind !== 'lift' && colours(edge)).has(village)).toBe(true)
  })

  it('cannot go up without a lift', () => {
    expect(reachable(graph, village, (edge) => edge.kind !== 'lift').has(lift('Grand Plan').to)).toBe(false)
  })
})

it('has rescue numbers that can be dialled from any phone', () => {
  const { emergency }: ResortPack = JSON.parse(readFileSync('resorts/sainte-foy/pack.json', 'utf8'))
  expect(emergency.map(({ phone }) => phone)).toContain('112')
  for (const { phone, shown } of emergency) {
    expect(phone).toMatch(/^(112|\+\d{8,14})$/)
    if (phone !== '112') expect(shown.replaceAll(' ', '')).toBe(phone)
  }
})

it('lists each place once, even where it is mapped twice', () => {
  const seen = pack.places.map(({ kind, name }) => `${kind}:${name}`)
  expect(seen.filter((key, i) => seen.indexOf(key) !== i)).toEqual([])
  expect(pack.places.filter(({ name }) => name === 'Les Marquises')).toHaveLength(1)
})

it('has its main roads, with heights, inside the 3D ground', () => {
  const [south, west, north, east] = pack.terrain
  expect(pack.roads.filter(({ main }) => main).length).toBeGreaterThan(10)
  for (const { path } of pack.roads) {
    expect(path.length % 3).toBe(0)
    for (let i = 0; i < path.length; i += 3) {
      expect(path[i]).toBeGreaterThan(south - 0.01)
      expect(path[i]).toBeLessThan(north + 0.01)
      expect(path[i + 1]).toBeGreaterThan(west - 0.01)
      expect(path[i + 1]).toBeLessThan(east + 0.01)
      expect(path[i + 2]).toBeGreaterThan(500)
    }
  }
})
