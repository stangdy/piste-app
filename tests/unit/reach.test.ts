import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import type { Edge, Graph } from '../../core/graph'
import { destinations } from '../../core/places'
import { liftsBeyond, outOfReach, placesBeyond, tooHard } from '../../core/reach'
import type { ResortPack } from '../../core/resort'

const point = { lat: 0, lon: 0, ele: 0 }
const edge = (kind: Edge['kind'], from: number, to: number, line: number, difficulty: Edge['difficulty'] = null): Edge =>
  ({ kind, from, to, line, difficulty, name: null, path: [point, point], length: 100, rise: 0, time: 10 }) as Edge

describe('which lifts lead only to harder runs', () => {
  // Lift 1 goes up to a black run only; lift 2 to a black and a blue; lift 3 to a path, then lift 4, then a red.
  const graph: Graph = {
    nodes: [],
    edges: [
      edge('lift', 0, 1, 1), edge('run', 1, 0, 10, 'advanced'),
      edge('lift', 0, 2, 2), edge('run', 2, 0, 11, 'advanced'), edge('run', 2, 0, 12, 'easy'),
      edge('lift', 0, 3, 3), edge('link', 3, 4, 13), edge('lift', 4, 5, 4), edge('run', 5, 0, 14, 'intermediate'),
    ],
  } as Graph

  it('greys a lift with only harder runs from its top', () => {
    expect(liftsBeyond(graph, 'easy')).toEqual(new Set([1, 3, 4]))
  })

  it('keeps a lift with any run they’ll ski, however far on by paths and other lifts', () => {
    expect(liftsBeyond(graph, 'intermediate')).toEqual(new Set([1]))
    expect(liftsBeyond(graph, 'advanced')).toEqual(new Set())
  })

  it('leaves out a lift that leads to no runs at all', () => {
    const village = { ...graph, edges: [...graph.edges, edge('lift', 0, 9, 5)] } as Graph
    expect(liftsBeyond(village, 'easy').has(5)).toBe(false)
    expect(liftsBeyond(village, 'advanced').size).toBe(0)
  })

  it('counts ungraded runs as fine', () => {
    expect(tooHard(null, 'novice')).toBe(false)
    expect(tooHard('easy', 'novice')).toBe(true)
  })
})

it('at Sainte Foy, keeps every lift for a skier of reds, and greys some for beginners', () => {
  const { graph }: ResortPack = JSON.parse(readFileSync('resorts/sainte-foy/pack.json', 'utf8'))
  const lifts = new Set(graph.edges.filter((e) => e.kind === 'lift').map((e) => e.line))
  expect(liftsBeyond(graph, 'advanced').size).toBe(0)
  const beginner = liftsBeyond(graph, 'novice')
  expect(beginner.size).toBeGreaterThan(0)
  expect(beginner.size).toBeLessThan(lifts.size)
})

it('keeps back in the lists only the runs and lifts that are too hard, and nothing for a skier of blacks', () => {
  for (const id of ['sainte-foy', 'tignes']) {
    const pack: ResortPack = JSON.parse(readFileSync(`resorts/${id}/pack.json`, 'utf8'))
    const all = destinations(pack)
    const kept = (hardest: 'easy' | 'intermediate' | 'advanced') => all.filter((to) => outOfReach(pack, to, hardest, liftsBeyond(pack.graph, hardest)))
    expect(kept('advanced')).toEqual([])
    expect(kept('intermediate').filter(({ kind }) => kind === 'run').every(({ difficulty }) => difficulty === 'advanced')).toBe(true)
    expect(kept('easy').length).toBeGreaterThan(kept('intermediate').length)
    expect(kept('easy').every(({ kind }) => kind === 'run' || kind === 'lift')).toBe(true)
  }
})

describe('places only got to by harder runs', () => {
  const load = (id: string): ResortPack => JSON.parse(readFileSync(`resorts/${id}/pack.json`, 'utf8'))
  const names = (id: string, hardest: 'novice' | 'easy' | 'intermediate' | 'advanced', kind: string) => {
    const pack = load(id)
    return [...placesBeyond(pack, destinations(pack), hardest)].filter((to) => to.kind === kind).map(({ name }) => name)
  }

  it('keeps back food and toilets up the mountain for a beginner, but none in the village', () => {
    expect(names('sainte-foy', 'novice', 'restaurant').sort()).toEqual(['Chez Léon', 'Les Brevettes', 'Les Marquises', 'Snack'])
    expect(names('sainte-foy', 'novice', 'toilets').sort()).toEqual(['Toilets at Marquise', 'Toilettes Grand Plan'])
  })

  it('keeps back no food or toilets there from a skier of blues', () => {
    expect(names('sainte-foy', 'easy', 'restaurant')).toEqual([])
    expect(names('sainte-foy', 'easy', 'toilets')).toEqual([])
  })

  it('never keeps back a village restaurant, though only harder runs pass it', () => {
    const kept = names('tignes', 'novice', 'restaurant')
    for (const name of ['Le Shamrock', 'SOS Pizza', 'Chez Juliane', 'Le Moose', 'Taverne des Neiges']) expect(kept).not.toContain(name)
    for (const name of ['Le Palet', 'Le Panoramic', 'La Folie Douce']) expect(kept).toContain(name)
  })

  it('keeps back nothing from a skier of blacks', () => {
    for (const id of ['sainte-foy', 'tignes']) {
      const pack = load(id)
      expect(placesBeyond(pack, destinations(pack), 'advanced').size).toBe(0)
    }
  })
})
