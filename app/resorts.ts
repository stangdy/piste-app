import type { ResortPack } from '../core/resort.ts'

const packs = import.meta.glob<string>('../resorts/*/pack.json', { query: '?url', import: 'default', eager: true })

const terrains = import.meta.glob<string>('../resorts/*/terrain.png', { query: '?url', import: 'default', eager: true })

/** Loads the only resort for now. A picker comes with the second one. */
export async function loadResort(): Promise<{ pack: ResortPack; terrainUrl: string }> {
  const [file, url] = Object.entries(packs)[0] ?? []
  const terrain = file && terrains[file.replace('pack.json', 'terrain.png')]
  if (!url || !terrain) throw new Error('No resort in this build')
  const response = await fetch(url)
  if (!response.ok) throw new Error(`Resort pack: ${response.status}`)
  // The map library needs a full address, not one relative to the page.
  return { pack: await response.json(), terrainUrl: new URL(terrain, location.href).href }
}
