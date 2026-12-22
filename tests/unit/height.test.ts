import { describe, expect, it } from 'vitest'
import type { Edge, Graph, Point } from '../../core/graph'
import { createHeightGauge, heightAlong, heightAt } from '../../core/height'
import { locate } from '../../core/locate'
import type { Fix } from '../../core/types'

/** Two runs side by side, about 22 m apart on the map, one 60 m above the other. */
const run = (lon: number, ele: number, name: string): Edge => {
  const path: Point[] = [
    { lat: 45.5, lon, ele: ele + 50 },
    { lat: 45.495, lon, ele },
  ]
  return { line: null, kind: 'run', name, difficulty: 'easy', from: 0, to: 1, path, length: 556, rise: -50, time: 60 }
}
const graph: Graph = { nodes: [], edges: [run(6.9, 1500, 'Low'), run(6.90028, 1560, 'High')] }
const fix: Fix = { lat: 45.4975, lon: 6.9001, accuracy: 8, altitude: null, course: null, speed: null, time: 0 }
const nameAt = (height: number | null) => graph.edges[locate(graph, fix, null, height)!.edge]!.name

describe('height', () => {
  it('reads the map’s height part-way along a path', () => {
    expect(heightAlong(graph.edges[0]!.path, 0, 0.5)).toBeCloseTo(1525)
    expect(heightAt(graph.edges[0]!.path, 278)).toBeCloseTo(1525, 0)
    expect(heightAt(graph.edges[0]!.path, 10_000)).toBe(1500)
  })

  it('tells apart runs side by side at different heights', () => {
    expect(nameAt(null)).toBe('Low')
    expect(nameAt(1586)).toBe('High')
    expect(nameAt(1525)).toBe('Low')
  })

  it('gives no height until tied to the map, then follows the barometer and settles with the weather', () => {
    const gauge = createHeightGauge()
    gauge.reading(0)
    expect(gauge.height()).toBeNull()
    gauge.tie(1500)
    expect(gauge.height()).toBe(1500)
    gauge.reading(-40)
    expect(gauge.height()).toBe(1460)
    // The weather moves the barometer by 10 m: one tie moves part of the way, more settle it.
    gauge.reading(-30)
    gauge.tie(1460)
    expect(gauge.height()).toBeGreaterThan(1460)
    for (let i = 0; i < 30; i++) gauge.tie(1460)
    expect(gauge.height()).toBeCloseTo(1460, 0)
  })
})
