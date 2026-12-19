import { describe, expect, it } from 'vitest'
import { buildGraph, reachable, type Line } from '../../core/graph'

let nextId = 1
/** Points are [metres north, metres east, height], near 45° north. */
function line(kind: Line['kind'], name: string, at: [number, number, number][], nodeIds: number[], more: Partial<Line> = {}): Line {
  return {
    id: nextId++, kind, name, difficulty: kind === 'run' ? 'easy' : null, bothWays: false, duration: null, nodeIds,
    points: at.map(([n, e, ele]) => ({ lat: 45 + n / 111_195, lon: 6 + e / 78_627, ele })),
    ...more,
  }
}
const summary = (lines: Line[], join = 40) => {
  const { graph, warnings } = buildGraph(lines, join)
  return { graph, warnings, edges: graph.edges.map((e) => `${e.name ?? e.kind} ${e.from}>${e.to}`) }
}

describe('buildGraph', () => {
  it('cuts a run where another joins it part-way', () => {
    const main = line('run', 'main', [[300, 0, 300], [200, 0, 200], [0, 0, 0]], [1, 2, 3])
    const side = line('run', 'side', [[300, 200, 300], [200, 0, 200]], [4, 2])
    expect(summary([main, side]).edges).toEqual(['main 0>1', 'main 1>2', 'side 3>1'])
  })

  it('sends lifts up and runs down, however they were drawn', () => {
    const { graph, warnings } = summary([
      line('lift', 'lift', [[500, 0, 500], [0, 0, 0]], [1, 2]),
      line('run', 'run', [[0, 0, 0], [500, 0, 500]], [2, 1]),
    ])
    expect(graph.edges.map((e) => [e.name, Math.sign(e.rise)])).toEqual([['lift', 1], ['run', -1]])
    expect(warnings).toEqual([expect.stringContaining('drawn uphill by 500 m')])
  })

  it('does not let a run join a lift part-way up', () => {
    const lift = line('lift', 'lift', [[0, 0, 0], [250, 0, 250], [500, 0, 500]], [1, 2, 3])
    const run = line('run', 'run', [[250, 200, 300], [250, 0, 250], [250, -200, 200]], [4, 2, 5])
    const { graph } = summary([lift, run])
    expect(graph.edges.filter((e) => e.name === 'lift')).toHaveLength(1)
    expect(graph.edges.filter((e) => e.name === 'run')).toHaveLength(1)
  })

  it('closes a small gap with a link both ways, cutting the other run', () => {
    const main = line('run', 'main', [[300, 0, 300], [0, 0, 0]], [1, 2])
    const side = line('run', 'side', [[300, 200, 300], [150, 20, 150]], [3, 4])
    const { graph } = summary([main, side])
    const links = graph.edges.filter((e) => e.kind === 'link')
    expect(links).toHaveLength(2)
    expect(links[0]!.length).toBeCloseTo(20, 0)
    expect(graph.edges.filter((e) => e.name === 'main').map((e) => Math.round(e.length))).toEqual([150, 150])
  })

  it('reports a gap that is too big instead of closing it', () => {
    const main = line('run', 'main', [[300, 0, 300], [0, 0, 0]], [1, 2])
    const side = line('run', 'side', [[300, 10, 300], [150, 60, 150]], [3, 4])
    const { graph, warnings } = summary([main, side])
    expect(graph.edges.filter((e) => e.kind === 'link')).toHaveLength(2) // the start only
    expect(warnings).toContainEqual(expect.stringMatching(/side .* end meets nothing; nearest is 60 m away/))
  })

  it('allows travel both ways on level connections', () => {
    const { edges } = summary([line('run', 'flat', [[0, 0, 100], [100, 0, 100]], [1, 2], { bothWays: true })])
    expect(edges).toEqual(['flat 0>1', 'flat 1>0'])
  })
})

it('follows only allowed edges', () => {
  const black = line('run', 'black', [[300, 0, 300], [0, 0, 0]], [1, 2], { difficulty: 'advanced' })
  const { graph } = summary([black])
  expect(reachable(graph, 0).has(1)).toBe(true)
  expect(reachable(graph, 0, (e) => e.difficulty !== 'advanced').has(1)).toBe(false)
})
