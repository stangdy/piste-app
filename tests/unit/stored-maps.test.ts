import type { StyleSpecification } from 'maplibre-gl'
import { expect, it, vi } from 'vitest'

const style = {
  version: 8,
  sources: {
    base: { type: 'raster', tiles: ['https://tiles.example/{z}/{x}/{y}.png'] },
    heights: { type: 'raster-dem', tiles: ['https://heights.invalid/{z}/{x}/{y}'] },
    runs: { type: 'geojson', data: { type: 'FeatureCollection', features: [] } },
  },
  layers: [],
} as StyleSpecification

it('leaves addresses alone until the app serves stored maps', async () => {
  const { throughStore } = await import('../../app/views/stored-maps')
  expect(throughStore(style)).toBe(style)
})

it('sends web tiles to the app on its own scheme, leaving made-up and local ones alone', async () => {
  vi.resetModules()
  const { serveStoredMaps, throughStore } = await import('../../app/views/stored-maps')
  serveStoredMaps('app-tile')

  const sources = throughStore(style).sources as Record<string, { tiles?: string[] }>
  expect(sources.base?.tiles).toEqual(['app-tile://tiles.example/{z}/{x}/{y}.png'])
  expect(sources.heights?.tiles).toEqual(['https://heights.invalid/{z}/{x}/{y}'])
  expect(sources.runs?.tiles).toBeUndefined()
})
