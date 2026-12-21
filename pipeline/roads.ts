// Downloads the roads around a resort, for the cars and buses on its 3D map: node pipeline/roads.ts <resort id>
// They come from IGN, the French mapping agency, with the height of the road at every point.
import { readFile, writeFile } from 'node:fs/promises'
import type { Box } from '../core/resort.ts'
import { joinPieces, type Piece } from './join.ts'

/** Roads for cars, open, and not made up for the map's sake. */
const DRIVEN = new Set(['Route à 1 chaussée', 'Route à 2 chaussées', 'Bretelle', 'Rond-point', 'Type autoroutier'])
/** IGN ranks roads from 1, the most important, to 6. These and higher count as main roads. */
const MAIN = 4
const PAGE = 1000

interface Section {
  geometry: { type: string; coordinates: number[][] | number[][][] }
  properties: { nature: string; importance: string; etat_de_l_objet: string; fictif: boolean; acces_vehicule_leger: string | null }
}

async function ask(url: string): Promise<Response> {
  for (let attempt = 1; ; attempt++) {
    const response = await fetch(url, { headers: { 'user-agent': 'resort-data-pipeline/1.0' }, signal: AbortSignal.timeout(180_000) }).catch(() => null)
    if (response?.ok) return response
    if (attempt === 4) throw new Error(`no answer from ${url}: ${response?.status}`)
    await new Promise((resolve) => setTimeout(resolve, attempt * 3000))
  }
}

async function sections(box: Box): Promise<Section[]> {
  const found: Section[] = []
  for (let start = 0; ; start += PAGE) {
    const query = new URLSearchParams({
      SERVICE: 'WFS', VERSION: '2.0.0', REQUEST: 'GetFeature', TYPENAMES: 'BDTOPO_V3:troncon_de_route', OUTPUTFORMAT: 'application/json',
      BBOX: `${box.join(',')},urn:ogc:def:crs:EPSG::4326`, COUNT: String(PAGE), STARTINDEX: String(start), SORTBY: 'cleabs',
    })
    const { features } = (await (await ask(`https://data.geopf.fr/wfs/ows?${query}`)).json()) as { features: Section[] }
    found.push(...features)
    if (features.length < PAGE) return found
  }
}

const id = process.argv[2]
if (!id) throw new Error('usage: node pipeline/roads.ts <resort id>')
const dir = new URL(`../resorts/${id}/`, import.meta.url)
// The roads go where the 3D map's ground does.
const { bounds } = JSON.parse(await readFile(new URL('terrain.json', dir), 'utf8')) as { bounds: Box }
const [south, west, north, east] = bounds

const pieces: Piece[] = []
for (const { geometry, properties } of await sections(bounds)) {
  const { nature, importance, etat_de_l_objet, fictif, acces_vehicule_leger } = properties
  if (!DRIVEN.has(nature) || fictif || etat_de_l_objet !== 'En service' || acces_vehicule_leger === 'Physiquement impossible') continue
  const lines = (geometry.type === 'MultiLineString' ? geometry.coordinates : [geometry.coordinates]) as number[][][]
  for (const line of lines) {
    // A few points have no height (IGN gives 0 or less): they take theirs from the points either side.
    const known = line.flatMap((point, i) => (point[2]! > 0 ? [i] : []))
    if (line.length < 2 || known.length === 0) continue
    for (let i = 0; i < line.length; i++) {
      if (line[i]![2]! > 0) continue
      const before = known.findLast((k) => k < i)
      const after = known.find((k) => k > i)
      const [a, b] = [before ?? after!, after ?? before!]
      line[i]![2] = a === b ? line[a]![2]! : line[a]![2]! + ((line[b]![2]! - line[a]![2]!) * (i - a)) / (b - a)
    }
    // IGN sends whole sections that cross the box; only the parts inside it are kept, each as a piece.
    let inside: [number, number, number][] = []
    for (const [lon, lat, height] of [...line, [NaN, NaN, NaN]]) {
      if (lat! >= south && lat! <= north && lon! >= west && lon! <= east) inside.push([lon!, lat!, height!])
      else {
        if (inside.length >= 2) pieces.push({ main: Number(importance) <= MAIN, points: inside })
        inside = []
      }
    }
  }
}
const roads = joinPieces(pieces).map(({ main, points }) => ({
  main,
  // About a metre and ten centimetres is plenty, and keeps the file small.
  path: points.flatMap(([lon, lat, height]) => [Number(lat.toFixed(5)), Number(lon.toFixed(5)), Number(height.toFixed(1))]),
}))
await writeFile(new URL('roads.json', dir), JSON.stringify({ source: 'IGN BD TOPO', roads }) + '\n')
const points = roads.reduce((sum, { path }) => sum + path.length / 3, 0)
console.log(`roads.json: ${roads.length} roads (${roads.filter(({ main }) => main).length} main) from ${pieces.length} pieces, ${points} points`)
