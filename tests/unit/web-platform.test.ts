import { afterEach, describe, expect, it, vi } from 'vitest'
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
    return { watchPosition, clearWatch: vi.fn(), getCurrentPosition: vi.fn<Geolocation['getCurrentPosition']>() }
  }

  it.each([[1, false], [2, true], [3, true]])('asking for permission: error code %i still means yes: %s', async (code, yes) => {
    const geolocation = fakeGeolocation()
    const asked = createWebPlatform(fakeWindow({ geolocation })).location.requestPermission()
    geolocation.getCurrentPosition.mock.calls[0]![1]!({ code, PERMISSION_DENIED: 1 } as GeolocationPositionError)
    expect((await asked).ok).toBe(yes)
  })

  it('asking for permission: a reading means yes', async () => {
    const geolocation = fakeGeolocation()
    const asked = createWebPlatform(fakeWindow({ geolocation })).location.requestPermission()
    geolocation.getCurrentPosition.mock.calls[0]![0]({} as GeolocationPosition)
    expect(await asked).toEqual({ ok: true, value: undefined })
  })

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

  it('does not mind someone changing their mind', async () => {
    const closed = { share: () => Promise.reject(new DOMException('', 'AbortError')) }
    expect(await createWebPlatform(fakeWindow(closed)).share.url('a', 'b')).toEqual({ ok: true, value: undefined })
  })
})

describe('keepAwake', () => {
  it('asks again after a trip to another app, until stopped', async () => {
    const release = vi.fn(async () => {})
    const request = vi.fn(async () => ({ release }))
    const document = Object.assign(new EventTarget(), { hidden: false })
    const result = await createWebPlatform(Object.assign(fakeWindow({ wakeLock: { request } }), { document })).keepAwake.start()
    document.dispatchEvent(new Event('visibilitychange'))
    expect(request).toHaveBeenCalledTimes(2)
    if (result.ok) result.value()
    document.dispatchEvent(new Event('visibilitychange'))
    expect(request).toHaveBeenCalledTimes(2)
  })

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
      delete: async ({ url }: { url: string }) => stored.delete(url),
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

  it('removes maps that are no longer used', async () => {
    const maps = fakeStore(async () => new Response('tile'))
    await maps.save(TILE, signal)
    await maps.save(`${TILE}3`, signal)
    expect(await maps.keepOnly([TILE])).toEqual({ ok: true, value: undefined })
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

describe('compass', () => {
  /** Android has no permission step; iPhones add one, and their own direction. */
  function phone(sensor: object, extras: object = {}) {
    const win = Object.assign(fakeWindow({}), { DeviceOrientationEvent: sensor }, extras)
    const turn = (name: string, reading: object) => win.dispatchEvent(Object.assign(new Event(name), reading))
    return { compass: createWebPlatform(win).compass, turn }
  }
  afterEach(() => void vi.useRealTimers())

  it('asks on an iPhone, and reports a refusal', async () => {
    expect(await phone({ requestPermission: async () => 'granted' }).compass.requestPermission()).toEqual({ ok: true, value: undefined })
    expect(await phone({ requestPermission: async () => 'denied' }).compass.requestPermission()).toEqual({ ok: false, reason: 'denied' })
    expect(await phone({}).compass.requestPermission()).toEqual({ ok: true, value: undefined })
  })

  it('uses the iPhone’s direction once it has settled, until stopped', () => {
    const { compass, turn } = phone({})
    const seen: number[] = []
    const stop = compass.watch((degrees) => seen.push(degrees), vi.fn())
    turn('deviceorientation', { webkitCompassHeading: -1 })
    turn('deviceorientation', { webkitCompassHeading: 123 })
    stop()
    turn('deviceorientation', { webkitCompassHeading: 200 })
    expect(seen).toEqual([123])
  })

  it('allows for an iPhone on its side, but only when it really is', () => {
    const onHeading = vi.fn()
    for (const [innerWidth, innerHeight] of [[390, 840], [840, 390]]) {
      const { compass, turn } = phone({}, { innerWidth, innerHeight, screen: { orientation: { angle: 90 } } })
      const stop = compass.watch(onHeading, vi.fn())
      turn('deviceorientation', { webkitCompassHeading: 10 })
      stop()
    }
    expect(onHeading.mock.calls).toEqual([[10], [100]])
  })

  it('works the direction out on Android, allowing for a screen on its side', () => {
    const { compass, turn } = phone({}, { ondeviceorientationabsolute: null, screen: { orientation: { angle: 90 } } })
    const onHeading = vi.fn()
    compass.watch(onHeading, vi.fn())()
    const stop = compass.watch(onHeading, vi.fn())
    turn('deviceorientation', { alpha: 10, beta: 0, gamma: 0, absolute: false })
    turn('deviceorientationabsolute', { alpha: 350, beta: 0, gamma: 0, absolute: true })
    stop()
    expect(onHeading).toHaveBeenCalledOnce()
    expect(onHeading.mock.calls[0]![0]).toBeCloseTo(100)
  })

  it('says so when no reading arrives', () => {
    vi.useFakeTimers()
    const onError = vi.fn()
    phone({}).compass.watch(vi.fn(), onError)
    vi.advanceTimersByTime(5000)
    expect(onError).toHaveBeenCalledExactlyOnceWith('failed')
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
  expect(await platform.share.copy('a')).toEqual(unsupported)
  expect(await platform.storage.get('a')).toEqual(unsupported)
  expect(await platform.keepAwake.start()).toEqual(unsupported)
  expect(await platform.offlineMaps.missing(['a'])).toEqual(unsupported)
  expect(await platform.offlineMaps.protect()).toEqual(unsupported)
  expect(await platform.offlineMaps.keepOnly(['a'])).toEqual(unsupported)
})

describe('device', () => {
  it.each([[2, true], [4, false], [8, false], [undefined, false]])('with %s GB of memory is modest: %s', (deviceMemory, modest) => {
    expect(createWebPlatform(fakeWindow({ deviceMemory })).device.modest()).toBe(modest)
  })
})

describe('feel', () => {
  it('buzzes for turns, trouble and arriving where it can, but not for taps', () => {
    const vibrate = vi.fn(() => true)
    const platform = createWebPlatform(fakeWindow({ vibrate }))
    platform.feel('tap')
    expect(vibrate).not.toHaveBeenCalled()
    platform.feel('turn')
    platform.feel('warning')
    platform.feel('arrived')
    expect(vibrate).toHaveBeenCalledTimes(3)
    expect(vibrate.mock.calls[0]).toEqual([[80, 60, 80]])
  })

  it('stays silent where it can’t buzz', () => {
    expect(() => createWebPlatform(fakeWindow({})).feel('turn')).not.toThrow()
  })
})
