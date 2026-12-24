import { describe, expect, it } from 'vitest'
import type { ResortConfig } from '../../core/resort'
import type { LatLon } from '../../core/types'
import { buildPack } from '../../pipeline/pack'
import { coordinateKey, type OsmElement, type Source } from '../../pipeline/source'

/**
 * A made-up resort: two lifts with a run between them that stops 150 m short
 * of the second lift, a run home, a magic carpet on its own, and a lift beyond the resort's box.
 */
const at = (lat: number, lon: number): LatLon => ({ lat, lon })
const points: Record<number, LatLon & { ele: number }> = {
  1: { ...at(45.0, 7.0), ele: 1500 }, 2: { ...at(45.01, 7.0), ele: 2000 },
  3: { ...at(45.01, 7.006), ele: 1980 }, 4: { ...at(45.0, 7.01), ele: 1600 },
  5: { ...at(45.00135, 7.01), ele: 1550 }, 6: { ...at(45.01, 7.01), ele: 2010 },
  7: { ...at(45.003, 7.008), ele: 1700 }, 8: { ...at(45.0032, 7.008), ele: 1710 },
  9: { ...at(45.005, 7.05), ele: 1700 }, 10: { ...at(45.01, 7.05), ele: 2100 },
}
const way = (id: number, nodes: number[], tags: Record<string, string>): OsmElement => ({ type: 'way', id, nodes, tags, geometry: nodes.map((n) => at(points[n]!.lat, points[n]!.lon)) })
const boundary: OsmElement = { type: 'way', id: 100, tags: { landuse: 'winter_sports' }, geometry: [at(44.99, 6.99), at(44.99, 7.06), at(45.02, 7.06), at(45.02, 6.99), at(44.99, 6.99)] }
const elements = [
  boundary,
  way(11, [1, 2], { aerialway: 'chair_lift', name: 'Alpha' }),
  way(12, [2, 3, 4], { 'piste:type': 'downhill', 'piste:difficulty': 'easy', name: 'Long' }),
  way(13, [5, 6], { aerialway: 'chair_lift', name: 'Beta' }),
  way(16, [6, 1], { 'piste:type': 'downhill', 'piste:difficulty': 'easy', name: 'Home' }),
  way(14, [7, 8], { aerialway: 'magic_carpet', name: 'Carpet' }),
  way(15, [9, 10], { aerialway: 'chair_lift', name: 'Neighbour' }),
]
const source: Source = {
  mapDate: '2026-12-21T00:00:00Z',
  elements,
  heights: Object.fromEntries(Object.values(points).map((p) => [coordinateKey(p), p.ele])),
}
const config = (more: Partial<ResortConfig>): ResortConfig => ({
  id: 'test', name: 'Test', bbox: [44.99, 6.99, 45.02, 7.03], boundaryWay: 100, elevation: 'ign', ignDate: '2026-12-21', joinDistance: 40,
  lifts: { Alpha: [], Beta: [], Carpet: [] }, toiletsAtLifts: [], emergency: [], timeZone: 'Europe/Paris',
  liftHours: null, liftFeed: null, webcams: [], baseMaps: [], ...more,
})
const build = (more: Partial<ResortConfig>) => buildPack(config(more), source, config({}).bbox, null)
const liftNames = (more: Partial<ResortConfig>) => build(more).pack.graph.edges.filter((e) => e.kind === 'lift').map((e) => e.name)

describe('resort settings for imperfect map data', () => {
  it('keeps out lifts beyond the resort box, even inside the ski area', () => {
    expect(liftNames({})).not.toContain('Neighbour')
  })

  it('reports lifts that cannot be reached', () => {
    const { problems } = build({})
    expect(problems).toContain('no way from the top of Alpha to the bottom of Beta')
    expect(problems).toContain('no way from the top of Alpha to the bottom of Carpet')
  })

  it('joins places the map misses with a link both ways', () => {
    const { problems, pack } = build({ links: [{ nodes: [4, 5], note: 'test' }], standalone: ['Carpet'] })
    expect(problems).toEqual([])
    expect(pack.graph.edges.filter((e) => e.kind === 'run' && e.line === -1)).toHaveLength(2)
  })

  it('reports a link to a node that is not in the data', () => {
    expect(build({ links: [{ nodes: [4, 999], note: 'test' }] }).problems).toContain('link 1 names a map node that is not in the data')
  })

  it('lets beginner lifts stand alone, but only lifts that exist', () => {
    const { problems } = build({ links: [{ nodes: [4, 5], note: 'test' }], standalone: ['Carpet', 'Gamma'] })
    expect(problems).toEqual(['"Gamma" is listed as standalone, but is not a lift'])
  })

  it('leaves out ways it is told to', () => {
    const names = liftNames({ leaveOut: [14], lifts: { Alpha: [], Beta: [] } })
    expect(names).not.toContain('Carpet')
  })

  it('keeps which drawn map puts its place names over a picture', () => {
    const baseMaps = [
      { id: 'photo', name: 'Photo', tiles: 'https://example.test/{z}/{x}/{y}.jpg', maxZoom: 18, names: 'drawn', attribution: 'Photo' },
      { id: 'drawn', name: 'Drawn', tiles: 'https://example.test/{z}/{x}/{y}.pbf', maxZoom: 15, style: 'plan-ign', attribution: 'Drawn' },
    ]
    expect(build({ baseMaps }).pack.baseMaps[0]!.names).toBe('drawn')
  })

  it('tells a funicular in a tunnel from one in the open', () => {
    const withTrain = (tags: Record<string, string>) => {
      const changed = elements.map((e) => (e.id === 11 ? way(11, [1, 2], { railway: 'funicular', name: 'Alpha', ...tags }) : e))
      return buildPack(config({}), { ...source, elements: changed }, config({}).bbox, null).pack.liftStyles['Alpha']!
    }
    expect(withTrain({ tunnel: 'yes' })).toMatchObject({ type: 'train', underground: true })
    expect(withTrain({ layer: '-2' })).toMatchObject({ type: 'train', underground: true })
    expect(withTrain({}).underground).toBeUndefined()
    expect(build({}).pack.liftStyles['Beta']!.underground).toBeUndefined()
  })

  it('tells cable cars from gondolas, and what each drag lift pulls with', () => {
    const styleOf = (tags: Record<string, string>) => {
      const changed = elements.map((e) => (e.id === 11 ? way(11, [1, 2], { name: 'Alpha', ...tags }) : e))
      return buildPack(config({}), { ...source, elements: changed }, config({}).bbox, null).pack.liftStyles['Alpha']!
    }
    expect(styleOf({ aerialway: 'cable_car' }).type).toBe('tram')
    expect(styleOf({ aerialway: 'gondola' }).type).toBe('cabin')
    expect(styleOf({ aerialway: 't-bar' }).bar).toBe('T')
    expect(styleOf({ aerialway: 'drag_lift' }).bar).toBe('T')
    expect(styleOf({ aerialway: 'platter' }).bar).toBe('button')
    expect(styleOf({ aerialway: 'rope_tow' }).bar).toBe('rope')
    expect(styleOf({ aerialway: 'chair_lift' }).bar).toBeUndefined()
  })
})
