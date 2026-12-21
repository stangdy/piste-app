// Downloads a resort's map data and heights: node pipeline/fetch.ts <resort id>
import { readFile, writeFile } from 'node:fs/promises'
import type { ResortConfig } from '../core/resort.ts'
import type { LatLon } from '../core/types.ts'
import { post } from './http.ts'
import { ignHeights } from './ign.ts'
import { coordinateKey, positionOf, type OsmElement, type Source } from './source.ts'

const OVERPASS = 'https://overpass-api.de/api/interpreter'

async function fetchMap(config: ResortConfig) {
  const query = `[out:json][timeout:60][bbox:${config.bbox.join(',')}];
    (way(${config.boundaryWay});way[aerialway];way[railway=funicular];way["piste:type"~"^(downhill|connection)$"];)->.lines;
    (node[natural~"^(peak|saddle)$"][name];node[place~"^(village|hamlet)$"][name];
     nwr[amenity~"^(restaurant|parking)$"][name];nwr[amenity=toilets];)->.places;
    .lines out body geom; .places out body center;`
  const data = await post(OVERPASS, { body: new URLSearchParams({ data: query }) })
  return { mapDate: data.osm3s.timestamp_osm_base as string, elements: data.elements as OsmElement[] }
}

async function fetchHeights(points: LatLon[]): Promise<Record<string, number>> {
  const unique = [...new Map(points.map((p) => [coordinateKey(p), p])).entries()].sort(([a], [b]) => (a < b ? -1 : 1))
  const heights = await ignHeights(unique.map(([, p]) => p))
  return Object.fromEntries(unique.map(([key], i) => [key, Math.round(heights[i]! * 10) / 10]))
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
