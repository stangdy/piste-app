import { readFileSync } from 'node:fs'
import { validateStyleMin } from '@maplibre/maplibre-gl-style-spec'
import { expect, it } from 'vitest'

const text = readFileSync('styles/plan-ign.json', 'utf8')
const layers: { id: string; type: string; layout?: Record<string, unknown> }[] = JSON.parse(text)

it('is a valid style', () => {
  const style = {
    version: 8,
    sources: { topo: { type: 'vector', tiles: ['https://tiles.test/{z}/{x}/{y}.pbf'] } },
    layers: layers.map((layer) => ({ ...layer, source: 'topo' })),
  }
  expect(validateStyleMin(style as never).map((problem) => problem.message)).toEqual([])
})

it('keeps its names upright, and needs nothing from the network', () => {
  expect(text).not.toContain('http')
  expect(text).not.toMatch(/"(icon-image|fill-pattern|line-pattern|text-rotate)"/)
  const names = layers.filter((layer) => layer.type === 'symbol')
  expect(names.length).toBeGreaterThan(10)
  for (const { layout } of names) {
    expect(layout!['text-font']).toEqual(['sans-serif'])
    if (layout!['symbol-placement'] === 'line') expect(layout!['text-keep-upright']).toBe(true)
    else expect(layout!['text-rotation-alignment'] ?? 'auto').not.toBe('map')
  }
})
