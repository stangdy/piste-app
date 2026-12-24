import { anchorFor, elsewhere } from '../../core/elsewhere.ts'
import type { Fix, LatLon } from '../../core/types.ts'
import type { Platform } from './types.ts'

/** Each moved reading's real one. */
const real = new WeakMap<Fix, Fix>()

/** Where they really are, for anything that must never be told otherwise, such as SOS. */
export const truly = (fix: Fix | null): Fix | null => (fix ? (real.get(fix) ?? fix) : null)

/**
 * Only in a build made with VITE_TEST_FROM_HOME, which goes in .env.ios.local and so never in git: the phone's
 * real movements, shown at the resort. The app, and friends, hear only the moved position.
 */
export function fromHome(platform: Platform, there: LatLon): Platform {
  let anchor: LatLon | null = null
  const move = (onFix: (fix: Fix) => void) => (fix: Fix) => {
    anchor ??= anchorFor(fix)
    const moved = elsewhere(fix, anchor, there)
    if (moved !== fix) real.set(moved, fix)
    onFix(moved)
  }
  const { location } = platform
  return {
    ...platform,
    location: {
      ...location,
      watch: (onFix, onError) => location.watch(move(onFix), onError),
      ...(location.watchAlways && { watchAlways: (metres, onFix, onError) => location.watchAlways!(metres, move(onFix), onError) }),
      ...(location.watchOnTheWay && { watchOnTheWay: (onFix, onError) => location.watchOnTheWay!(move(onFix), onError) }),
    },
  }
}
