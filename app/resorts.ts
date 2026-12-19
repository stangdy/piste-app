import type { ResortPack } from '../core/resort.ts'

const packs = import.meta.glob<string>('../resorts/*/pack.json', { query: '?url', import: 'default', eager: true })

/** Loads the only resort for now. A picker comes with the second one. */
export async function loadResort(): Promise<ResortPack> {
  const url = Object.values(packs)[0]
  if (!url) throw new Error('No resort pack in this build')
  const response = await fetch(url)
  if (!response.ok) throw new Error(`Resort pack: ${response.status}`)
  return response.json()
}
