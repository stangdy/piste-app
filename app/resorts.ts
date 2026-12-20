import type { ResortPack } from '../core/resort.ts'
import { unpackScenery, type Scenery } from '../core/scenery.ts'

const packs = import.meta.glob<string>('../resorts/*/pack.json', { query: '?url', import: 'default', eager: true })

const terrains = import.meta.glob<string>('../resorts/*/terrain.webp', { query: '?url', import: 'default', eager: true })

const sceneries = import.meta.glob<string>('../resorts/*/scenery.bin', { query: '?url&no-inline', import: 'default', eager: true })

const heightFiles = import.meta.glob<string>('../resorts/*/heights/*/*/*.png', { query: '?url&no-inline', import: 'default', eager: true })

/** Small pictures for choosing a map, named after the map they show. */
const pictureFiles = import.meta.glob<string>('../resorts/*/pictures/*.webp', { query: '?url&no-inline', import: 'default', eager: true })

/** The height tiles for the 3D view: 'level/column/row' and the address of each. */
export type Heights = Map<string, string>

interface Resort {
  pack: ResortPack
  terrainUrl: string
  heights: Heights
  scenery: () => Promise<Scenery>
  pictures: ReadonlyMap<string, string>
}

/** Loads the only resort for now. A picker comes with the second one. */
export async function loadResort(): Promise<Resort> {
  const [file, url] = Object.entries(packs)[0] ?? []
  const terrain = file && terrains[file.replace('pack.json', 'terrain.webp')]
  if (!url || !terrain) throw new Error('No resort in this build')
  const response = await fetch(url)
  if (!response.ok) throw new Error(`Resort pack: ${response.status}`)
  // The map library needs a full address, not one relative to the page.
  const folder = file.replace('pack.json', 'heights/')
  const heights = new Map(
    Object.entries(heightFiles)
      .filter(([path]) => path.startsWith(folder))
      .map(([path, address]) => [path.slice(folder.length).replace('.png', ''), new URL(address, location.href).href]),
  )
  const shelf = file.replace('pack.json', 'pictures/')
  const pictures = new Map(Object.entries(pictureFiles).filter(([path]) => path.startsWith(shelf)).map(([path, address]) => [path.slice(shelf.length).replace('.webp', ''), address]))
  const scenery = async () => unpackScenery(await (await fetch(sceneries[file.replace('pack.json', 'scenery.bin')]!)).arrayBuffer())
  return { pack: await response.json(), terrainUrl: new URL(terrain, location.href).href, heights, scenery, pictures }
}
