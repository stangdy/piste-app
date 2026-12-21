import { describe, expect, it } from 'vitest'
import type { Difficulty, Edge } from '../../core/graph.ts'
import { slopeAt, type Sample } from '../../core/line-details.ts'
import { english } from '../../core/phrase.ts'
import { summariseRun } from '../../core/run-summary.ts'

/** A run from a profile: its height every 10 m, given as the drop over each stretch. */
function run(difficulty: Difficulty, stretches: [metres: number, slope: number][], facing = 90) {
  const samples: Sample[] = []
  let [along, ele] = [0, 2000]
  samples.push({ along, ele, at: { lat: 45.58, lon: 6.9 } })
  for (const [metres, slope] of stretches) {
    for (let done = 0; done < metres; done += 10) {
      along += 10
      ele -= 10 * slope
      samples.push({ along, ele, at: { lat: 45.58, lon: 6.9 } })
    }
  }
  const steepest = samples.map((_, i) => slopeAt(samples, i)).reduce((a, b) => (b.slope > a.slope ? b : a))
  const edge = { kind: 'run', difficulty } as Edge
  return summariseRun({ edge, length: along, rise: ele - 2000, steepest, samples, facing }).map(english)
}

describe('summariseRun', () => {
  it('says how long and steep it is, in a word or two', () => {
    expect(run('easy', [[2400, 0.12]])[0]).toBe('A long, steady blue run.')
    expect(run('novice', [[500, 0.06]])[0]).toBe('A short, gentle green run.')
    expect(run('advanced', [[1000, 0.35]])[0]).toBe('A very steep black run.')
  })

  it('points out a steep part that stands out, and where it is', () => {
    const lines = run('intermediate', [[200, 0.42], [1000, 0.15]])
    expect(lines).toContain('The steepest part, 42%, is near the top.')
  })

  it('says when a run is unusually steep or easy for its colour', () => {
    expect(run('easy', [[400, 0.12], [150, 0.38], [400, 0.12]])).toContain('Steeper than most blue runs at its steepest.')
    expect(run('intermediate', [[1200, 0.12]])).toContain('Easy going for a red run.')
  })

  it('warns of a long flat stretch, and where', () => {
    const lines = run('easy', [[600, 0.15], [300, 0.02], [300, 0.15]])
    expect(lines.find((line) => line.startsWith('It flattens out'))).toBe('It flattens out for about 300\u00a0m halfway down: keep your speed up, especially on a snowboard.')
    expect(run('easy', [[600, 0.15], [80, 0.02], [300, 0.15]]).some((line) => line.startsWith('It flattens out'))).toBe(false)
  })

  it('keeps the wording apart from the values, for translating', () => {
    const [first] = summariseRun({ edge: { kind: 'run', difficulty: 'easy' } as never, length: 2400, rise: -290, steepest: { slope: 0.12, from: 0, to: 50 }, samples: [], facing: 90 })
    expect(first).toEqual({ text: 'A {size}, {feel} {kind}.', vars: { size: 'long', feel: 'steady', kind: 'blue run' } })
  })

  it('says what facing north or south means for the snow', () => {
    expect(run('easy', [[1000, 0.15]], 10).at(-1)).toMatch(/^It faces north/)
    expect(run('easy', [[1000, 0.15]], 180).at(-1)).toMatch(/^It faces south/)
    expect(run('easy', [[1000, 0.15]], 90).some((line) => line.includes('faces'))).toBe(false)
  })
})
