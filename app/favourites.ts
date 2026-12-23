import type { Platform } from './platform/types.ts'
import { load } from './saved.ts'

/** Runs and lifts they've starred, by kind and name, newest first. Kept on this device, per resort. */
export interface Favourites {
  keys(): string[]
  has(key: string): boolean
  /** Stars it, or takes the star away. */
  toggle(key: string): void
}

const isKeys = (value: unknown): value is string[] => Array.isArray(value) && value.every((each) => typeof each === 'string')

export async function loadFavourites(platform: Platform, resortId: string): Promise<Favourites> {
  const saved = await load<string[]>(platform, `favourites-${resortId}`, [], isKeys)
  return {
    keys: () => saved.get(),
    has: (key) => saved.get().includes(key),
    toggle(key) {
      const now = saved.get()
      void saved.set(now.includes(key) ? now.filter((each) => each !== key) : [key, ...now])
    },
  }
}
