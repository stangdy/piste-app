import { samePicture } from '../core/fingerprint.ts'
import type { OfficialMap } from '../core/resort.ts'
import { look } from './picture.ts'
import type { Platform } from './platform/types.ts'

export type Fetched = { ok: true; image: Blob; kept: boolean } | { ok: false; reason: 'changed' | 'failed' }

export type OfficialStore = ReturnType<typeof createOfficialStore>

/** The resort's drawing, kept on this device after the first time. */
export function createOfficialStore(platform: Platform, official: OfficialMap) {
  // A new version of the drawing gets a new name, so an old copy is never used with new positions.
  const key = `official-map-${official.version}`

  const saved = async (): Promise<Blob | null> => {
    const found = await platform.storage.get(key)
    return found.ok ? found.value : null
  }
  return {
    saved,
    /** Gets it straight from the resort, never from us. */
    async fetch(): Promise<Fetched> {
      try {
        const response = await fetch(official.url)
        if (!response.ok) return { ok: false, reason: 'failed' }
        const image = await response.blob()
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
