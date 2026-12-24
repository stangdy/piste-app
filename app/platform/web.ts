import { headingFromAngles, normalise } from '../../core/heading'
import type { Failure, Platform, Result } from './types'

const fail = (reason: Failure): { ok: false; reason: Failure } => ({ ok: false, reason })
/** Also named in vite.config.ts, where the service worker reads it. */
const MAP_STORE = 'offline-maps'

/** Stored files need an address, though nothing is ever fetched from it. */
const FILE_STORE = 'files'
const fileUrl = (key: string) => `https://files.invalid/${encodeURIComponent(key)}`

/** A device with no compass stays silent, so this is how long to wait for one. Milliseconds. */
const COMPASS_PATIENCE = 3000

/** Buzzes, in milliseconds on and off, where the browser can buzz at all. Taps are left alone: a buzz is too coarse for them. */
const BUZZES = { tap: [], turn: [80, 60, 80], warning: [250], arrived: [60, 40, 60, 40, 160] } as const

/** Phones with less than this struggle with 3D scenery. Gigabytes. */
const ENOUGH_MEMORY = 4

/** iPhones add a ready-made compass direction. They and newer Android phones ask permission first. */
type OrientationEvent = DeviceOrientationEvent & { webkitCompassHeading?: number }
type OrientationSensor = { requestPermission?: () => Promise<'granted' | 'denied'> }

const unsupported = async () => fail('unsupported')

async function attempt<T>(action: () => Promise<T>): Promise<Result<T>> {
  try {
    return { ok: true, value: await action() }
  } catch (error) {
    const denied = error instanceof DOMException && error.name === 'NotAllowedError'
    return fail(denied ? 'denied' : 'failed')
  }
}

export function createWebPlatform(win: Window = window): Platform {
  const nav = win.navigator

  return {
    connectivity: {
      watch(onChange) {
        const report = () => onChange(nav.onLine)
        win.addEventListener('online', report)
        win.addEventListener('offline', report)
        report()
        return () => {
          win.removeEventListener('online', report)
          win.removeEventListener('offline', report)
        }
      },
    },

    location: {
      requestPermission() {
        if (!('geolocation' in nav)) return Promise.resolve(fail('unsupported'))
        return new Promise((resolve) => {
          const yes = () => resolve({ ok: true, value: undefined })
          nav.geolocation.getCurrentPosition(
            yes,
            // Being indoors or slow to find satellites still means they said yes.
            (error) => resolve(error.code === error.PERMISSION_DENIED ? fail('denied') : { ok: true, value: undefined }),
            { maximumAge: Infinity, timeout: 20_000 },
          )
          // Where the browser says, a yes counts straight away, without waiting for a reading.
          void nav.permissions
            ?.query({ name: 'geolocation' })
            .then((status) => {
              if (status.state === 'granted') return yes()
              status.addEventListener('change', () => status.state === 'granted' && yes())
            })
            .catch(() => {})
        })
      },
      watch(onFix, onError) {
        if (!('geolocation' in nav)) {
          onError('unsupported')
          return () => {}
        }
        const id = nav.geolocation.watchPosition(
          ({ coords, timestamp }) =>
            onFix({
              lat: coords.latitude,
              lon: coords.longitude,
              accuracy: coords.accuracy,
              altitude: coords.altitude,
              // Browsers report NaN for the heading when standing still.
              course: Number.isFinite(coords.heading) ? coords.heading : null,
              speed: coords.speed,
              time: timestamp,
            }),
          (error) => onError(error.code === error.PERMISSION_DENIED ? 'denied' : 'failed'),
          { enableHighAccuracy: true },
        )
        return () => nav.geolocation.clearWatch(id)
      },
    },

    share: {
      url: async (title, url) =>
        !('share' in nav)
          ? fail('unsupported')
          : attempt(() =>
              nav.share({ title, url }).catch((error: unknown) => {
                if (!(error instanceof DOMException && error.name === 'AbortError')) throw error
              }),
            ),
      copy: async (text) => (nav.clipboard ? attempt(() => nav.clipboard.writeText(text)) : fail('unsupported')),
    },

    storage: {
      get: async (key) => {
        if (!win.caches) return fail('unsupported')
        return attempt(async () => (await (await win.caches.open(FILE_STORE)).match(fileUrl(key)))?.blob() ?? null)
      },
      set: async (key, value) => {
        if (!win.caches) return fail('unsupported')
        return attempt(async () => {
          // Raw data, not the Blob itself, which iPhones may not keep.
          const response = new Response(await value.arrayBuffer(), { headers: { 'content-type': value.type } })
          await (await win.caches.open(FILE_STORE)).put(fileUrl(key), response)
        })
      },
      remove: async (key) => {
        if (!win.caches) return fail('unsupported')
        return attempt(async () => void (await (await win.caches.open(FILE_STORE)).delete(fileUrl(key))))
      },
    },

    offlineMaps: {
      missing: async (urls) => {
        if (!win.caches) return fail('unsupported')
        return attempt(async () => {
          const store = await win.caches.open(MAP_STORE)
          const stored = new Set((await store.keys()).map((request) => request.url))
          return urls.filter((url) => !stored.has(new URL(url).href))
        })
      },
      save: async (url, signal) => {
        if (!win.caches) return fail('unsupported')
        try {
          // 'no-store' tells the service worker not to keep a second copy.
          const response = await win.fetch(url, { signal, cache: 'no-store' })
          if (response.status !== 200) throw new Error(`${response.status} for ${url}`)
          await (await win.caches.open(MAP_STORE)).put(url, response)
          return { ok: true, value: undefined }
        } catch (error) {
          const full = error instanceof Error && error.name === 'QuotaExceededError'
          return { ok: false, reason: full ? 'full' : 'failed' }
        }
      },
      keepOnly: async (urls) => {
        if (!win.caches) return fail('unsupported')
        return attempt(async () => {
          const store = await win.caches.open(MAP_STORE)
          const wanted = new Set(urls.map((url) => new URL(url).href))
          const extra = (await store.keys()).filter((request) => !wanted.has(request.url))
          await Promise.all(extra.map((request) => store.delete(request)))
        })
      },
      protect: async () => {
        if (!nav.storage?.persist) return fail('unsupported')
        return attempt(async () => {
          if (!(await nav.storage.persist())) throw new Error('Not granted')
        })
      },
    },

    device: {
      languages: () => (nav.languages?.length ? nav.languages : [nav.language ?? 'en']),
      // iPhones keep this to themselves.
      modest: () => ((nav as Navigator & { deviceMemory?: number }).deviceMemory ?? Infinity) < ENOUGH_MEMORY,
      installed: () => false,
      describe: () => Promise.resolve(`Website${win.matchMedia('(display-mode: standalone)').matches ? ', from the home screen' : ''}, ${nav.userAgent}`),
    },

    ask: async ({ title, message }) => window.confirm(`${title}\n\n${message}`),

    feel(kind) {
      const buzz = BUZZES[kind]
      if (buzz.length && 'vibrate' in nav) nav.vibrate([...buzz])
    },

    keepAwake: {
      start: async () => {
        if (!('wakeLock' in nav)) return fail('unsupported')
        return attempt(async () => {
          let lock = await nav.wakeLock.request('screen')
          let stopped = false
          // Devices drop the lock whenever the app leaves the screen, so ask again on the way back.
          const renew = async () => {
            if (win.document.hidden) return
            const next = await nav.wakeLock.request('screen').catch(() => null)
            if (next && stopped) void next.release()
            else if (next) lock = next
          }
          win.document?.addEventListener('visibilitychange', renew)
          return () => {
            stopped = true
            win.document?.removeEventListener('visibilitychange', renew)
            void lock.release()
          }
        })
      },
    },

    compass: {
      requestPermission: async () => {
        const sensor = (win as { DeviceOrientationEvent?: OrientationSensor }).DeviceOrientationEvent
        if (!sensor) return fail('unsupported')
        if (!sensor.requestPermission) return { ok: true, value: undefined }
        const answer = await attempt(() => sensor.requestPermission!())
        if (!answer.ok) return answer
        return answer.value === 'granted' ? { ok: true, value: undefined } : fail('denied')
      },
      watch(onHeading, onError) {
        if (!('DeviceOrientationEvent' in win)) {
          onError('unsupported')
          return () => {}
        }
        // Android keeps true compass directions apart from ones that start at zero.
        const name = 'ondeviceorientationabsolute' in win ? 'deviceorientationabsolute' : 'deviceorientation'
        const silent = setTimeout(() => onError('failed'), COMPASS_PATIENCE)
        const onEvent = (event: Event) => {
          const { webkitCompassHeading: ready, absolute, alpha, beta, gamma } = event as OrientationEvent
          let heading: number
          let turned = win.screen?.orientation?.angle ?? 0
          // iPhones report -1 until the compass has settled.
          if (typeof ready === 'number') {
            if (ready < 0) return
            heading = ready
            // Apple's devices are taller than wide when upright, so any turn reported then is wrong.
            if (win.innerHeight > win.innerWidth) turned = 0
          } else if (absolute && alpha !== null && beta !== null && gamma !== null) {
            heading = headingFromAngles(alpha, beta, gamma)
          } else return
          clearTimeout(silent)
          // Sensors measure from the phone's own top edge, wherever the screen's top is now.
          onHeading(normalise(heading + turned))
        }
        win.addEventListener(name, onEvent)
        return () => {
          clearTimeout(silent)
          win.removeEventListener(name, onEvent)
        }
      },
    },
    // Not built until first needed.
    files: { pick: unsupported, save: unsupported },
  }
}
