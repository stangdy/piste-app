import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import type { Edge, Graph } from '../../core/graph'
import { liftsBeyond, tooHard } from '../../core/reach'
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
