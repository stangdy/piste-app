import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { distance } from '../../core/geo'
import { lineAt, lineDetails, liftAfter, liftTo, progress, runsFrom } from '../../core/line-details'
import type { ResortPack } from '../../core/resort'

const { graph }: ResortPack = JSON.parse(readFileSync('resorts/sainte-foy/pack.json', 'utf8'))
const named = (name: string) => graph.edges.find((edge) => edge.name === name)!

describe('line details', () => {
  it('describes every run and lift without nonsense', () => {
    for (const edge of graph.edges) {
      if (edge.kind === 'link') continue
      const details = lineDetails(graph, edge)
      const { samples, length, rise, steepest, chain } = details
      const label = edge.name ?? String(edge.line)
      expect(length, label).toBeGreaterThan(0)
      expect(samples[0]!.along, label).toBe(0)
      expect(samples.at(-1)!.along, label).toBeCloseTo(length, 3)
      expect(samples.at(-1)!.ele - samples[0]!.ele, label).toBeCloseTo(rise, 3)
      expect(steepest.slope, label).toBeGreaterThanOrEqual(Math.abs(rise) / length - 0.001)
      expect(steepest.slope, label).toBeLessThan(1.2)
      // One unbroken way.
      chain.slice(1).forEach((each, i) => expect(graph.edges[each]!.from, label).toBe(graph.edges[chain[i]!]!.to))
      for (let i = 1; i < samples.length; i++) expect(distance(samples[i - 1]!.at, samples[i]!.at), label).toBeLessThan(10.1)
    }
  })

  it('knows which lifts and runs join up', () => {
    const arpettaz = lineDetails(graph, named("L'Arpettaz"))
    expect(liftTo(graph, arpettaz)!.lift.name).toBe('Arpettaz')
    expect(liftAfter(graph, arpettaz)).not.toBeNull()
    const lift = graph.edges.find((edge) => edge.kind === 'lift' && edge.name === 'Arpettaz')!
    expect(runsFrom(graph, lift).map((run) => run.name)).toContain("L'Arpettaz")
    expect(lineDetails(graph, lift).rise).toBeGreaterThan(100)
  })

  it('finds the line under a finger, and where a skier is on it', () => {
    const run = named('Plan Bois')
    const at = run.path[Math.floor(run.path.length / 2)]!
    expect(lineAt(graph, at, 20)?.name).toBe('Plan Bois')
    expect(lineAt(graph, { lat: 45.6, lon: 6.95 }, 20)).toBeNull()
    const details = lineDetails(graph, run)
    expect(progress(graph, details, details.start)).toBe(0)
    expect(progress(graph, details, { edge: details.chain[1]!, along: 5, away: 0 })).toBeCloseTo(graph.edges[details.chain[0]!]!.length + 5)
    expect(progress(graph, details, null)).toBeNull()
  })
})
