import type { Box, ResortPack } from '../core/resort.ts'
import { t } from './i18n.ts'
import { tilesCovering, tileUrl } from '../core/tiles.ts'
import { remind } from './reminders.ts'
import { byId } from './dom.ts'
import type { Heights } from './resorts.ts'
import type { Platform, Stop } from './platform/types.ts'
import { load } from './saved.ts'

/**
 * Tile levels to store, with less area covered as the detail grows. Where a level
 * is missing, the map enlarges the one before. At level 17 a pixel is under a metre.
 */
/** Far-off mountains on the horizon in 3D, this many degrees beyond. Drawn maps are heavy at these levels, so they get only the first. */
const HORIZON = 0.6
const HORIZON_LEVELS = [8, 10] as const
const SURROUNDINGS_LEVELS = [8, 13] as const
const RESORT_LEVELS = [14, 15] as const
const SLOPES_LEVELS = [16, 17] as const
/** Kept low to stay within the map server's limits. */
const AT_ONCE = 6
const TRIES = 4
/** Measured averages over a resort's tiles, for pictures and for maps drawn on the phone. */
const MB_PER_PICTURE = 0.013
const MB_PER_DRAWN = 0.034
const MB_PER_HEIGHTS = 0.046

/** Every tile needed to use the maps anywhere in the resort, with its rough size in MB. */
export function resortTiles(pack: ResortPack, surroundings: Box, heights: Heights): Map<string, number> {
  const [south, west, north, east] = surroundings
  const horizon = tilesCovering([south - HORIZON, west - HORIZON, north + HORIZON, east + HORIZON], ...HORIZON_LEVELS)
  const tiles = [
    ...tilesCovering(surroundings, ...SURROUNDINGS_LEVELS),
    ...tilesCovering(pack.bbox, ...RESORT_LEVELS),
    ...tilesCovering(pack.terrain, ...SLOPES_LEVELS),
  ]
  return new Map([
    ...pack.baseMaps.flatMap((base) =>
      [...horizon.filter((tile) => !base.style || tile.z === HORIZON_LEVELS[0]), ...tiles]
        .filter((tile) => tile.z <= base.maxZoom)
        .map((tile): [string, number] => [tileUrl(base.tiles, tile), base.style ? MB_PER_DRAWN : MB_PER_PICTURE]),
    ),
    ...[...heights.values()].map((url): [string, number] => [url, MB_PER_HEIGHTS]),
  ])
}

const isList = (value: unknown): value is string[] => Array.isArray(value) && value.every((item) => typeof item === 'string')

/** Asked once, while setting up: save the maps as soon as the app starts. */
export const savedMapsWanted = (platform: Platform) => load<boolean>(platform, 'save-maps-now', false, (value): value is boolean => typeof value === 'boolean')

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

/** Offers to store the satellite and topographic maps until every tile is on the device. */
export async function setUpDownload(platform: Platform, sizes: Map<string, number>, resort: string, others: string[]): Promise<void> {
  const button = byId('download')
  const status = byId('maps-ready')
  const { offlineMaps, keepAwake } = platform
  const tiles = [...sizes.keys()]

  let running: AbortController | null = null
  let online = true
  let problem = ''
  const found = await offlineMaps.missing(tiles)
  if (!found.ok) {
    status.textContent = t('Maps can’t be saved on this device')
    return
  }
  let missing = found.value
  // Maps no resort uses any more would only take up space. Each resort notes its own, so that
  // opening one never throws away another's.
  void (async () => {
    const mine = await load<string[]>(platform, `tiles-${resort}`, [], isList)
    await mine.set(tiles)
    const theirs = await Promise.all(others.map(async (id) => (await load<string[]>(platform, `tiles-${id}`, [], isList)).get()))
    await offlineMaps.keepOnly([...tiles, ...theirs.flat()])
  })()

  const show = () => {
    const percent = Math.floor((1 - missing.length / tiles.length) * 100)
    const done = missing.length === 0
    button.hidden = done || (!online && !running)
    if (running) button.textContent = t('Saving maps {percent}%: tap to pause', { percent })
    else {
      const recommended = document.createElement('mark')
      recommended.textContent = t('Recommended')
      button.replaceChildren(t('Save maps offline'), recommended)
    }
    // A dot on the menu button, until they're saved.
    remind('maps', button.hidden || running ? null : { colour: '#34c759' })
    status.textContent = done
      ? t('Satellite and topographic maps saved')
      : problem || (percent > 0 ? t('Maps {percent}% saved', { percent }) : t('Satellite and topographic maps not saved yet'))
    byId('download-problem').hidden = !problem
    byId('download-problem').textContent = problem
  }

  async function save(url: string, signal: AbortSignal) {
    for (let attempt = 1; ; attempt++) {
      const result = await offlineMaps.save(url, signal)
      if (result.ok || result.reason === 'full' || attempt === TRIES || signal.aborted) return result
      await wait(500 * 2 ** attempt)
    }
  }

  async function run() {
    const control = new AbortController()
    running = control
    problem = ''
    show()
    let letSleep: Stop | undefined
    void keepAwake.start().then((lock) => {
      if (!lock.ok) return
      if (running === control) letSleep = lock.value
      else lock.value()
    })
    await offlineMaps.protect()

    const queue = [...missing]
    const left = new Set(missing)
    await Promise.all(
      Array.from({ length: AT_ONCE }, async () => {
        for (let url = queue.shift(); url && !control.signal.aborted; url = queue.shift()) {
          const result = await save(url, control.signal)
          if (control.signal.aborted) return
          if (!result.ok) {
            problem =
              result.reason === 'full'
                ? t('Not enough space on this phone to save the maps.')
                : t('Saving maps stopped. Check your signal, then tap to carry on.')
            control.abort()
            return
          }
          left.delete(url)
          missing = [...left]
          show()
        }
      }),
    )
    running = null
    letSleep?.()
    show()
  }

  button.addEventListener('click', () => {
    if (running) running.abort()
    else void run()
  })
  // They asked for them while setting up: once only.
  const wanted = await savedMapsWanted(platform)
  if (wanted.get()) {
    await wanted.set(false)
    if (missing.length) void run()
  }
  platform.connectivity.watch((now) => {
    online = now
    show()
  })
}
