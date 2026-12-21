// Builds a resort's pack from its downloaded data: node pipeline/build.ts <resort id>
import { readFile, writeFile } from 'node:fs/promises'
import type { Box, ResortConfig } from '../core/resort.ts'
import type { OfficialMatch } from './official.ts'
import { buildPack, serialise } from './pack.ts'

const id = process.argv[2]
if (!id) throw new Error('usage: node pipeline/build.ts <resort id>')
const dir = new URL(`../resorts/${id}/`, import.meta.url)
const read = async (name: string) => JSON.parse(await readFile(new URL(name, dir), 'utf8'))

const config: ResortConfig = await read('resort.json')
// A new resort has no terrain yet; until it does, the pack uses the whole area.
const terrain: Box = await read('terrain.json').then((file) => file.bounds, () => config.bbox)
const official: OfficialMatch | null = await read('official-map.json').catch((error) => {
  if (error.code === 'ENOENT') return null
  throw error
})
// Roads are only for the traffic on the 3D map, so a resort without them still builds.
const roads = await read('roads.json').then((file) => file.roads, () => [])
const { pack, warnings, problems } = buildPack(config, await read('source.json'), terrain, official, roads)
for (const warning of warnings) console.log(`warning: ${warning}`)
for (const problem of problems) console.error(`PROBLEM: ${problem}`)
if (problems.length > 0) {
  console.error('Pack not written.')
  process.exit(1)
}
const text = serialise(pack)
await writeFile(new URL('pack.json', dir), text)
const count = (kind: string) => pack.graph.edges.filter((edge) => edge.kind === kind).length
console.log(
  `${id}: ${count('lift')} lifts, ${count('run')} run sections, ${count('link')} links, ` +
    `${pack.areas.length} areas, ${pack.places.length} places, ${Math.round(text.length / 1024)} KB`,
)
