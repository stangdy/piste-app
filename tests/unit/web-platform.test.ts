import { describe, expect, it, vi } from 'vitest'
import { createWebPlatform } from '../../app/platform/web'

function fakeWindow(navigator: object): Window {
  return Object.assign(new EventTarget(), { navigator }) as unknown as Window
}

describe('connectivity', () => {
  it('reports the current state, then changes until stopped', () => {
    const navigator = { onLine: true }
    const win = fakeWindow(navigator)
    const seen: boolean[] = []
    const stop = createWebPlatform(win).connectivity.watch((online) => seen.push(online))

    navigator.onLine = false
    win.dispatchEvent(new Event('offline'))
    stop()
    navigator.onLine = true
    win.dispatchEvent(new Event('online'))

    expect(seen).toEqual([true, false])
  })
})

describe('location', () => {
  function fakeGeolocation() {
    const watchPosition = vi.fn<Geolocation['watchPosition']>(() => 7)
    return { watchPosition, clearWatch: vi.fn() }
  }

  it('converts readings and treats a NaN heading as unknown', () => {
    const geolocation = fakeGeolocation()
    const onFix = vi.fn()
    const stop = createWebPlatform(fakeWindow({ geolocation })).location.watch(onFix, vi.fn())
    geolocation.watchPosition.mock.calls[0]![0]({
      coords: { latitude: 1, longitude: 2, accuracy: 5, altitude: null, heading: NaN, speed: 0 },
      timestamp: 99,
    } as GeolocationPosition)
    stop()

    expect(onFix).toHaveBeenCalledWith({
      lat: 1, lon: 2, accuracy: 5, altitude: null, course: null, speed: 0, time: 99,
    })
    expect(geolocation.clearWatch).toHaveBeenCalledWith(7)
  })

  it.each([[1, 'denied'], [2, 'failed'], [3, 'failed']])('maps error code %i to %s', (code, reason) => {
    const geolocation = fakeGeolocation()
    const onError = vi.fn()
    createWebPlatform(fakeWindow({ geolocation })).location.watch(vi.fn(), onError)
    geolocation.watchPosition.mock.calls[0]![1]!({ code, PERMISSION_DENIED: 1 } as GeolocationPositionError)
    expect(onError).toHaveBeenCalledWith(reason)
  })
})

describe('share', () => {
  it('tells a refusal apart from a failure', async () => {
    const refused = { share: () => Promise.reject(new DOMException('', 'NotAllowedError')) }
    const broken = { share: () => Promise.reject(new Error()) }
    expect(await createWebPlatform(fakeWindow(refused)).share.url('a', 'b')).toEqual({ ok: false, reason: 'denied' })
    expect(await createWebPlatform(fakeWindow(broken)).share.url('a', 'b')).toEqual({ ok: false, reason: 'failed' })
  })
})

describe('keepAwake', () => {
  it('releases the lock when stopped', async () => {
    const release = vi.fn(async () => {})
    const result = await createWebPlatform(fakeWindow({ wakeLock: { request: async () => ({ release }) } })).keepAwake.start()
    if (!result.ok) throw new Error('expected a lock')
    result.value()
    expect(release).toHaveBeenCalledOnce()
  })
})

it('reports unsupported features instead of throwing', async () => {
  const platform = createWebPlatform(fakeWindow({}))
  const onError = vi.fn()
  platform.location.watch(vi.fn(), onError)
  platform.compass.watch(vi.fn(), onError)
  expect(onError.mock.calls).toEqual([['unsupported'], ['unsupported']])

  const unsupported = { ok: false, reason: 'unsupported' }
  expect(await platform.compass.requestPermission()).toEqual(unsupported)
  expect(await platform.files.pick('image/*')).toEqual(unsupported)
  expect(await platform.share.url('a', 'b')).toEqual(unsupported)
  expect(await platform.storage.get('a')).toEqual(unsupported)
  expect(await platform.keepAwake.start()).toEqual(unsupported)
})
