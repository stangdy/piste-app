import { distance, insideBox } from '../core/geo.ts'
import { en, t } from './i18n.ts'
import type { ResortPack } from '../core/resort.ts'
import type { Fix } from '../core/types.ts'
import { byId } from './dom.ts'
import type { Failure, Platform, Stop } from './platform/types.ts'
import type { Switcher } from './views/switcher.ts'

const MESSAGES: Record<Failure, string> = {
  denied: en('Location is blocked. Allow it for this app in your phone’s settings.'),
  failed: en('Can’t find your position yet. Still trying.'),
  unsupported: en('This device can’t share its position.'),
}

/**
 * Shows the user's position, and keeps it centred while the button is on.
 * Calls back with each reading, whenever the button is tapped, and when following starts or stops.
 */
export function setUpPosition(platform: Platform, pack: ResortPack, views: Switcher, onPosition: (fix: Fix | null, atResort: boolean) => void, onAsk: () => void, onFollow: (on: boolean) => void) {
  const button = byId('locate')
  const message = byId('message')
  let stop: Stop | null = null
  let fix: Fix | null = null
  let following = true
  /** The last real reading, kept for when a demo ends. */
  let real: Fix | null = null
  let pretending = false

  const say = (text: string) => {
    message.textContent = text
    message.hidden = text === ''
  }
  const setFollowing = (on: boolean) => {
    following = on
    button.setAttribute('aria-pressed', String(on))
    views.follow(on)
    onFollow(on)
  }

  const show = (next: Fix) => {
    const first = fix === null
    fix = next
    views.showPosition(next)
    const atResort = insideBox(next, pack.bbox)
    onPosition(next, atResort)
    if (atResort) {
      say('')
      if (first && following) setFollowing(true)
    } else {
      // Keep the resort on screen instead of flying off to wherever they are.
      const [south, west, north, east] = pack.bbox
      const away = distance(next, { lat: (south + north) / 2, lon: (west + east) / 2 }) / 1000
      say(t('You’re {distance} km from {resort}.', { distance: Math.round(away), resort: pack.name }))
      setFollowing(false)
    }
  }

  const start = () => {
    stop ??= platform.location.watch((next) => {
      real = next
      if (!pretending) show(next)
    }, (reason) => {
      if (pretending) return
      say(t(MESSAGES[reason]))
      if (reason !== 'failed') {
        stop?.()
        stop = null
        setFollowing(false)
      }
    })
  }

  button.addEventListener('click', () => {
    start()
    onAsk()
    if (!fix) following = true
    else setFollowing(insideBox(fix, pack.bbox))
  })
  /** While navigating, where the phone allows it, readings carry on with the screen locked. */
  let stopOnTheWay: Stop | null = null
  // GPS is the main drain on the battery, so otherwise it runs only while the app is on screen.
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      stop?.()
      stop = null
    } else start()
  })
  start()

  return {
    /** Where they really are, whatever a demo shows. */
    real: () => real,
    /** Shows a made-up position instead of the real one, until called with null. */
    pretend(next: Fix | null) {
      pretending = next !== null
      if (!next) views.settle()
      if (next) return show(next)
      fix = null
      setFollowing(false)
      if (real) return show(real)
      views.showPosition(null)
      onPosition(null, false)
    },
    /** Moves the made-up position a little, for this frame only. Nothing but the map hears of it. */
    glide(next: Fix, seconds: number) {
      if (pretending) views.glide(next, seconds)
    },
    onUserMove: () => setFollowing(false),
    /** On while navigating: readings carry on with the screen locked, where the phone allows it. */
    onTheWay(on: boolean) {
      if (!on || !platform.location.watchOnTheWay) {
        stopOnTheWay?.()
        stopOnTheWay = null
        return
      }
      // On screen, the usual readings do; these fill in only while it's locked.
      stopOnTheWay ??= platform.location.watchOnTheWay((next) => {
        if (!document.hidden) return
        real = next
        if (!pretending) show(next)
      }, () => {})
    },
    /** Centres the map on the user, if they are at the resort. */
    follow() {
      if (fix && insideBox(fix, pack.bbox)) setFollowing(true)
    },
  }
}
