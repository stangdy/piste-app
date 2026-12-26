import { samePicture } from '../core/fingerprint.ts'
import type { OfficialMap } from '../core/resort.ts'
import { look } from './picture.ts'
import type { Platform } from './platform/types.ts'

export type Fetched = { ok: true; image: Blob; kept: boolean } | { ok: false; reason: 'changed' | 'failed' }

export type OfficialStore = ReturnType<typeof createOfficialStore>

/** Whether this device can get the drawing: one in a PDF needs the installed app. */
export const canFetch = (platform: Platform, official: OfficialMap | null): official is OfficialMap =>
  official !== null && (!official.page || platform.pdf !== undefined)

/** The resort's drawing, kept on this device after the first time. */
export function createOfficialStore(platform: Platform, official: OfficialMap) {
  // A new version of the drawing gets a new name, so an old copy is never used with new positions.
  const key = `official-map-${official.version}`

  const saved = async (): Promise<Blob | null> => {
    const found = await platform.storage.get(key)
    return found.ok ? found.value : null
  }
  const download = async (): Promise<Blob | null> => {
    if (official.page) return platform.pdf!.draw(official.url, official.page)
    const response = await fetch(official.url)
    return response.ok ? response.blob() : null
  }
  return {
    saved,
    /** Gets it straight from the resort, never from us. */
    async fetch(): Promise<Fetched> {
      try {
        const image = await download()
        if (!image) return { ok: false, reason: 'failed' }
        // The resort's server alters the file to suit each phone, so compare how it looks.
        if (!samePicture(await look(image), official.fingerprint)) return { ok: false, reason: 'changed' }
        const stored = await platform.storage.set(key, image)
        if (stored.ok) void platform.offlineMaps.protect()
        return { ok: true, image, kept: stored.ok }
      } catch {
        return { ok: false, reason: 'failed' }
      }
    },
  }
}
