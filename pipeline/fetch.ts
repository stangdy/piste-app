// Downloads a resort's map data and heights: node pipeline/fetch.ts <resort id>
import { readFile, writeFile } from 'node:fs/promises'
import type { ResortConfig } from '../core/resort.ts'
import type { LatLon } from '../core/types.ts'
import { coordinateKey, positionOf, type OsmElement, type Source } from './source.ts'

const OVERPASS = 'https://overpass-api.de/api/interpreter'
const IGN = 'https://data.geopf.fr/altimetrie/1.0/calcul/alti/rest/elevation.json'
const IGN_BATCH = 1000

async function post(url: string, init: RequestInit): Promise<any> {
  for (let attempt = 1; ; attempt++) {
    const response = await fetch(url, {
      ...init,
      method: 'POST',
      headers: { 'user-agent': 'resort-data-pipeline/1.0', ...init.headers },
      signal: AbortSignal.timeout(90_000),
    })
    if (response.ok) return response.json()
    if (attempt === 4) throw new Error(`${url} answered ${response.status}: ${(await response.text()).slice(0, 300)}`)
    await new Promise((resolve) => setTimeout(resolve, attempt * 5000))
  }
}

async function fetchMap(config: ResortConfig) {
  const query = `[out:json][timeout:60][bbox:${config.bbox.join(',')}];
    (way(${config.boundaryWay});way[aerialway];way["piste:type"~"^(downhill|connection)$"];)->.lines;
    (node[natural~"^(peak|saddle)$"][name];node[place~"^(village|hamlet)$"][name];
     nwr[amenity~"^(restaurant|parking)$"][name];)->.places;
    .lines out body geom; .places out body center;`
  const data = await post(OVERPASS, { body: new URLSearchParams({ data: query }) })
  return { mapDate: data.osm3s.timestamp_osm_base as string, elements: data.elements as OsmElement[] }
}

async function fetchHeights(points: LatLon[]): Promise<Record<string, number>> {
  const unique = [...new Map(points.map((p) => [coordinateKey(p), p])).entries()].sort(([a], [b]) => (a < b ? -1 : 1))
  const heights: Record<string, number> = {}
  for (let i = 0; i < unique.length; i += IGN_BATCH) {
    const batch = unique.slice(i, i + IGN_BATCH)
    const { elevations } = await post(IGN, {
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        lon: batch.map(([, p]) => p.lon).join('|'),
        lat: batch.map(([, p]) => p.lat).join('|'),
        resource: 'ign_rge_alti_wld',
        delimiter: '|',
        zonly: 'true',
      }),
    })
    if (elevations.length !== batch.length) throw new Error(`asked for ${batch.length} heights, got ${elevations.length}`)
    batch.forEach(([key], j) => {
      const z = typeof elevations[j] === 'number' ? elevations[j] : elevations[j].z
      // The service uses -99999 for places it has no data for.
      if (typeof z !== 'number' || z < -1000) throw new Error(`no height for ${key}`)
      heights[key] = Math.round(z * 10) / 10
    })
  }
  return heights
}

const id = process.argv[2]
if (!id) throw new Error('usage: node pipeline/fetch.ts <resort id>')
const dir = new URL(`../resorts/${id}/`, import.meta.url)
const config: ResortConfig = JSON.parse(await readFile(new URL('resort.json', dir), 'utf8'))

const { mapDate, elements } = await fetchMap(config)
const points = elements.flatMap((e) => (e.tags?.['area'] === 'yes' || e.id === config.boundaryWay ? [] : (e.geometry ?? [positionOf(e)!])))
const source: Source = { mapDate, elements, heights: await fetchHeights(points) }
await writeFile(new URL('source.json', dir), JSON.stringify(source) + '\n')
console.log(`${elements.length} map features as of ${mapDate}, ${Object.keys(source.heights).length} heights`)
