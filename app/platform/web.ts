import type { Failure, Platform, Result } from './types'

const fail = (reason: Failure): { ok: false; reason: Failure } => ({ ok: false, reason })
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
        'share' in nav ? attempt(() => nav.share({ title, url })) : fail('unsupported'),
    },

    keepAwake: {
      start: async () => {
        if (!('wakeLock' in nav)) return fail('unsupported')
        return attempt(async () => {
          const lock = await nav.wakeLock.request('screen')
          return () => void lock.release()
        })
      },
    },

    // Not built yet. Compass is due in Phase 3; files and storage when first needed.
    compass: {
      requestPermission: unsupported,
      watch(_onHeading, onError) {
        onError('unsupported')
        return () => {}
      },
    },
    files: { pick: unsupported, save: unsupported },
    storage: { get: unsupported, set: unsupported, remove: unsupported },
  }
}
