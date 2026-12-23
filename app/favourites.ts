import type { Platform } from './platform/types.ts'
import { t } from './i18n.ts'
import { load } from './saved.ts'

/** Runs and lifts they've starred, by kind and name, newest first. Kept on this device, per resort. */
export interface Favourites {
  keys(): string[]
  has(key: string): boolean
  /** Stars it, or takes the star away. */
  toggle(key: string): void
}

/** A star button for a run or lift (`key`), or hidden when there is nothing to star: empty, or filled once it's a favourite. */
export function starButton(button: HTMLElement, favourites: Favourites, key: () => string | null) {
  const draw = () => {
    const now = key()
    const on = now !== null && favourites.has(now)
    button.hidden = now === null
    button.setAttribute('aria-label', t(on ? 'Favourite' : 'Add to favourites'))
    button.dataset['symbol'] = on ? 'star.fill' : 'star'
    button.setAttribute('aria-pressed', String(on))
  }
  button.addEventListener('click', () => {
    const now = key()
    if (!now) return
    favourites.toggle(now)
    draw()
  })
  return draw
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
