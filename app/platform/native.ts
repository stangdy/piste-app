import { KeepAwake } from '@capacitor-community/keep-awake'
import { registerPlugin } from '@capacitor/core'
import type { BackgroundGeolocationPlugin, Location } from '@capacitor-community/background-geolocation'
import { Geolocation, type Position } from '@capacitor/geolocation'
import { Haptics, ImpactStyle, NotificationType } from '@capacitor/haptics'
import type { Fix } from '../../core/types'
import type { Platform } from './types'
import { MAP_STORE, SEEN_STORE, createWebPlatform } from './web'

/** Maps seen while browsing are kept up to this many, oldest dropped first, like the service worker on the web. */
const SEEN_LIMIT = 3000
/** Between the two knocks for a turn coming up. Milliseconds. */
const TURN_GAP = 180
/** How often to check that limit, in tiles kept. */
const SEEN_CHECK_EVERY = 200

/** The phone reports a negative number for anything it doesn't know. */
const known = (value: number | null | undefined) => (typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : null)

const fixOf = ({ coords, timestamp }: Position): Fix => ({
  lat: coords.latitude,
  lon: coords.longitude,
  accuracy: coords.accuracy,
  altitude: coords.altitude ?? null,
  course: known(coords.heading),
  speed: known(coords.speed),
  time: timestamp,
})

/** Keeps location coming with the app out of sight. Its own code is all on the phone's side. */
const Background = registerPlugin<BackgroundGeolocationPlugin>('BackgroundGeolocation')

const fixFrom = (location: Location): Fix => ({
  lat: location.latitude,
  lon: location.longitude,
  accuracy: location.accuracy,
  altitude: location.altitude,
  course: known(location.bearing),
  speed: known(location.speed),
  time: location.time ?? Date.now(),
})

/**
 * The installed iPhone app: the web platform, with the phone's own location and
 * keep-awake, and stored maps served by the app as there is no service worker.
 */
export function createNativePlatform(win: Window = window): Platform {
  const web = createWebPlatform(win)
  /** Only maps from the web need storing: the app's own files, such as heights, came installed with it. */
  const fromWeb = (url: string) => {
    const address = new URL(url, win.location.href)
    return /^https?:$/.test(address.protocol) && address.origin !== win.location.origin
  }
  let keptSince = 0

  const keepSeen = async (url: string, response: Response) => {
    const store = await win.caches.open(SEEN_STORE)
    await store.put(url, response)
    if (++keptSince < SEEN_CHECK_EVERY) return
    keptSince = 0
    const all = await store.keys()
    await Promise.all(all.slice(0, Math.max(0, all.length - SEEN_LIMIT)).map((request) => store.delete(request)))
  }

  return {
    ...web,
    location: {
      async requestPermission() {
        try {
          const status = await Geolocation.requestPermissions({ permissions: ['location'] })
          return status.location === 'denied' ? { ok: false, reason: 'denied' } : { ok: true, value: undefined }
        } catch {
          return { ok: false, reason: 'failed' }
        }
      },
      watch(onFix, onError) {
        let stopped = false
        const id = Geolocation.watchPosition({ enableHighAccuracy: true }, (position, error) => {
          if (stopped) return
          if (position) onFix(fixOf(position))
          else onError(/denied|permission/i.test(String(error?.message ?? error)) ? 'denied' : 'failed')
        }).catch(() => {
          if (!stopped) onError('failed')
          return null
        })
        return () => {
          stopped = true
          void id.then((callbackId) => {
            if (callbackId) void Geolocation.clearWatch({ id: callbackId })
          })
        }
      },
      watchAlways(metres, onFix, onError) {
        let stopped = false
        const id = Background.addWatcher(
          // Android shows this while it runs; iPhones show their own sign instead.
          { backgroundMessage: 'Sharing where you are with your group.', requestPermissions: true, stale: false, distanceFilter: metres },
          (location, error) => {
            if (stopped) return
            if (location) onFix(fixFrom(location))
            else if (error) onError(error.code === 'NOT_AUTHORIZED' ? 'denied' : 'failed')
          },
        ).catch(() => {
          if (!stopped) onError('failed')
          return null
        })
        return () => {
          stopped = true
          void id.then((watcher) => {
            if (watcher) void Background.removeWatcher({ id: watcher })
          })
        }
      },
    },
    feel(kind) {
      const done = () => {}
      if (kind === 'tap') void Haptics.impact({ style: ImpactStyle.Light }).catch(done)
      else if (kind === 'warning') void Haptics.notification({ type: NotificationType.Warning }).catch(done)
      else if (kind === 'arrived') void Haptics.notification({ type: NotificationType.Success }).catch(done)
      else {
        // Two firm knocks: easy to tell from anything else in a pocket.
        void Haptics.impact({ style: ImpactStyle.Heavy }).catch(done)
        setTimeout(() => void Haptics.impact({ style: ImpactStyle.Heavy }).catch(done), TURN_GAP)
      }
    },
    keepAwake: {
      async start() {
        try {
          await KeepAwake.keepAwake()
          // The phone keeps this through trips to other apps, so nothing to renew.
          return { ok: true, value: () => void KeepAwake.allowSleep() }
        } catch {
          return { ok: false, reason: 'failed' }
        }
      },
    },
    offlineMaps: {
      ...web.offlineMaps,
      missing: async (urls) => web.offlineMaps.missing(urls.filter(fromWeb)),
      save: async (url, signal) => (fromWeb(url) ? web.offlineMaps.save(url, signal) : { ok: true, value: undefined }),
      async load(url, signal) {
        const stored =
          (await (await win.caches.open(MAP_STORE)).match(url, { ignoreVary: true })) ??
          (await (await win.caches.open(SEEN_STORE)).match(url, { ignoreVary: true }))
        if (stored) return stored
        const response = await win.fetch(url, { signal })
        if (response.status === 200) void keepSeen(url, response.clone()).catch(() => {})
        return response
      },
      // Stored app data is the app's own and isn't cleared for space.
      protect: async () => ({ ok: true, value: undefined }),
    },
    device: { ...web.device, installed: () => true },
  }
}
