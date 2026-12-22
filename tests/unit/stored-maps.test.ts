import type { StyleSpecification } from 'maplibre-gl'
import { expect, it, vi } from 'vitest'

vi.mock('maplibre-gl', () => ({ addProtocol: vi.fn() }))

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

it('sends web tiles through the app, and asks it for them by their web address', async () => {
  vi.resetModules()
  const { addProtocol } = await import('maplibre-gl')
  const { serveStoredMaps, throughStore } = await import('../../app/views/stored-maps')
  const load = vi.fn(async () => new Response(new Uint8Array([1, 2, 3])))
  serveStoredMaps(load)

  const sources = throughStore(style).sources as Record<string, { tiles?: string[] }>
  expect(sources.base?.tiles).toEqual(['stored://tiles.example/{z}/{x}/{y}.png'])
  expect(sources.heights?.tiles).toEqual(['https://heights.invalid/{z}/{x}/{y}'])
  expect(sources.runs?.tiles).toBeUndefined()

  const handler = vi.mocked(addProtocol).mock.calls[0]![1]
  const result = await handler({ url: 'stored://tiles.example/1/2/3.png' }, new AbortController())
  expect(load).toHaveBeenCalledWith('https://tiles.example/1/2/3.png', expect.any(AbortSignal))
  expect(new Uint8Array(result.data as ArrayBuffer)).toEqual(new Uint8Array([1, 2, 3]))
})
