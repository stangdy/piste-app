import type { OfficialMap } from '../core/resort.ts'
import type { Platform } from './platform/types.ts'

export type Fetched = { ok: true; image: Blob; kept: boolean } | { ok: false; reason: 'changed' | 'failed' }

/** The resort's drawing, kept on this device after the first time. */
export function createOfficialStore(platform: Platform, official: OfficialMap) {
  // A new version of the drawing gets a new name, so an old copy is never used with new positions.
  const key = `official-map-${official.sha256}`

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
        if ((await sha256(image)) !== official.sha256) return { ok: false, reason: 'changed' }
        const stored = await platform.storage.set(key, image)
        if (stored.ok) void platform.offlineMaps.protect()
        return { ok: true, image, kept: stored.ok }
      } catch {
        return { ok: false, reason: 'failed' }
      }
    },
  }
}

async function sha256(data: Blob): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', await data.arrayBuffer())
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('')
}
