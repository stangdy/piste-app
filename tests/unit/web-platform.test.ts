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

describe('offlineMaps', () => {
  const TILE = 'https://tiles.test/?z=1&x=2'

  function fakeStore(fetch: () => Promise<Response>, put?: () => Promise<void>) {
    const stored = new Map<string, Response>()
    const store = {
      keys: async () => [...stored.keys()].map((url) => ({ url })),
      put: put ?? (async (url: string, response: Response) => void stored.set(url, response)),
    }
    return createWebPlatform(Object.assign(fakeWindow({}), { fetch, caches: { open: async () => store } })).offlineMaps
  }
  const { signal } = new AbortController()

  it('lists only what is not stored yet', async () => {
    const maps = fakeStore(async () => new Response('tile'))
    expect(await maps.save(TILE, signal)).toEqual({ ok: true, value: undefined })
    expect(await maps.missing([TILE, `${TILE}3`])).toEqual({ ok: true, value: [`${TILE}3`] })
  })

  it('does not store an error page', async () => {
    const maps = fakeStore(async () => new Response('busy', { status: 429 }))
    expect(await maps.save(TILE, signal)).toEqual({ ok: false, reason: 'failed' })
    expect(await maps.missing([TILE])).toEqual({ ok: true, value: [TILE] })
  })

  it('tells a full device apart from a failure', async () => {
    const maps = fakeStore(async () => new Response('tile'), async () => {
      throw new DOMException('', 'QuotaExceededError')
    })
    expect(await maps.save(TILE, signal)).toEqual({ ok: false, reason: 'full' })
  })
})

it('stores, returns and removes files', async () => {
  const files = new Map<string, Response>()
  const store = {
    match: async (url: string) => files.get(url),
    put: async (url: string, response: Response) => void files.set(url, response),
    delete: async (url: string) => files.delete(url),
  }
  const { storage } = createWebPlatform(Object.assign(fakeWindow({}), { caches: { open: async () => store } }))
  expect(await storage.get('map')).toEqual({ ok: true, value: null })
  await storage.set('map', new Blob(['drawing']))
  const found = await storage.get('map')
  expect(found.ok && (await found.value!.text())).toBe('drawing')
  await storage.remove('map')
  expect(await storage.get('map')).toEqual({ ok: true, value: null })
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
  expect(await platform.offlineMaps.missing(['a'])).toEqual(unsupported)
  expect(await platform.offlineMaps.protect()).toEqual(unsupported)
})
