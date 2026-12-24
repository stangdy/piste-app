import { rounded } from '../core/smooth.ts'
import type { Box, ResortPack } from '../core/resort.ts'
import { unpackScenery, type Scenery } from '../core/scenery.ts'

const packs = import.meta.glob<string>('../resorts/*/pack.json', { query: '?url', import: 'default', eager: true })

const terrains = import.meta.glob<string>('../resorts/*/terrain.webp', { query: '?url', import: 'default', eager: true })

const fars = import.meta.glob<string>('../resorts/*/far.webp', { query: '?url&no-inline', import: 'default', eager: true })

const sceneries = import.meta.glob<string>('../resorts/*/scenery.bin', { query: '?url&no-inline', import: 'default', eager: true })

const heightFiles = import.meta.glob<string>('../resorts/*/heights/*/*/*.png', { query: '?url&no-inline', import: 'default', eager: true })

/** Small pictures for choosing a map, named after the map they show. */
const pictureFiles = import.meta.glob<string>('../resorts/*/pictures/*.webp', { query: '?url&no-inline', import: 'default', eager: true })

/** Each resort's name, from its settings, for choosing between them before any is loaded. */
const names = import.meta.glob<string>('../resorts/*/resort.json', { import: 'name', eager: true })
/** And its area, to notice when they are in another one. */
const boxes = import.meta.glob<Box>('../resorts/*/resort.json', { import: 'bbox', eager: true })

const idOf = (file: string) => file.split('/')[2]!

/** Every resort in this build, by name, with a small picture of its map. */
export const catalog: { id: string; name: string; picture: string | null; bbox: Box }[] = Object.keys(packs)
  .map((file) => {
    const id = idOf(file)
    const settings = `../resorts/${id}/resort.json`
    return { id, name: names[settings] ?? id, picture: pictureFiles[`../resorts/${id}/pictures/piste.webp`] ?? null, bbox: boxes[settings] ?? [0, 0, 0, 0] }
  })
  .sort((a, b) => a.name.localeCompare(b.name))

/** The height tiles for the 3D view: 'level/column/row' and the address of each. */
export type Heights = Map<string, string>

interface Resort {
  pack: ResortPack
  terrainUrl: string
  /** The mountains beyond the ski area. */
  farUrl: string
  heights: Heights
  scenery: () => Promise<Scenery>
  pictures: ReadonlyMap<string, string>
}

/** Loads one resort's map data. */
export async function loadResort(id: string): Promise<Resort> {
  const file = `../resorts/${id}/pack.json`
  const url = packs[file]
  const terrain = file && terrains[file.replace('pack.json', 'terrain.webp')]
  const far = fars[file.replace('pack.json', 'far.webp')]
  if (!url || !terrain || !far) throw new Error('No resort in this build')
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
  const pack = (await response.json()) as ResortPack
  // Runs with their corners rounded off, as drawn and followed: smoother lines, the same download.
  pack.graph.edges = pack.graph.edges.map((edge) => (edge.kind === 'run' ? { ...edge, path: rounded(edge.path) } : edge))
  return { pack, terrainUrl: new URL(terrain, location.href).href, farUrl: new URL(far, location.href).href, heights, scenery, pictures }
}
