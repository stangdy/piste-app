import type { Box, ResortPack } from '../core/resort.ts'
import { t } from './i18n.ts'
import { clockIn, startOfDay } from '../core/clock.ts'
import { daylight, shadeOver, sunAlong, sunAt, sunnySpells, type HeightGrid } from '../core/sun.ts'
import type { LatLon } from '../core/types.ts'
import { byId } from './dom.ts'
import type { Heights } from './resorts.ts'
import type { Switcher } from './views/switcher.ts'
import type { SunAnswer, SunAsk, SunSetUp } from './sun-worker.ts'

/** The height tiles used: fine enough for ridges, few enough to read quickly. */
const LEVEL = 12
/** Ridges this far beyond the resort can still hide the sun. Degrees. */
const AROUND = 0.09
/** Grid spacing for the shade, in metres: finer where the phone can afford it. */
const FINE = 30
const COARSE = 60
const HORIZON = 45
/** How often through the day a run is checked. Minutes. */
const EVERY = 10
const MINUTE = 60_000
const METRES_PER_DEGREE = 111_320
const SHADE = [18, 32, 66, 110] as const


/** A grid of this many metres between points, over a box. */
function cells([south, west, north, east]: Box, metres: number): [columns: number, rows: number] {
  const across = Math.cos(((south + north) / 2) * (Math.PI / 180))
  return [Math.ceil(((east - west) * METRES_PER_DEGREE * across) / metres), Math.ceil(((north - south) * METRES_PER_DEGREE) / metres)]
}

/** Reads the mountain's heights out of the height tiles, which are pictures with the height in their colours. */
async function readHeights(heights: Heights, box: Box): Promise<HeightGrid> {
  const tiles = new Map<string, Uint8ClampedArray>()
  await Promise.all(
    [...heights].filter(([key]) => key.startsWith(`${LEVEL}/`)).map(async ([key, url]) => {
      const picture = await createImageBitmap(await (await fetch(url)).blob())
      const canvas = new OffscreenCanvas(picture.width, picture.height)
      const context = canvas.getContext('2d', { willReadFrequently: true })!
      context.drawImage(picture, 0, 0)
      tiles.set(key, context.getImageData(0, 0, picture.width, picture.height).data)
    }),
  )
  const [columns, rows] = cells(box, HORIZON)
  const [south, west, north, east] = box
  const scale = 2 ** LEVEL * 256
  const values = new Float32Array(columns * rows)
  for (let row = 0; row < rows; row++) {
    const lat = north - (row / (rows - 1)) * (north - south)
    const φ = lat * (Math.PI / 180)
    const y = ((1 - Math.log(Math.tan(φ) + 1 / Math.cos(φ)) / Math.PI) / 2) * scale
    for (let column = 0; column < columns; column++) {
      const x = ((west + (column / (columns - 1)) * (east - west) + 180) / 360) * scale
      const tile = tiles.get(`${LEVEL}/${Math.floor(x / 256)}/${Math.floor(y / 256)}`)
      const i = (Math.floor(y % 256) * 256 + Math.floor(x % 256)) * 4
      values[row * columns + column] = tile ? tile[i]! * 256 + tile[i + 1]! + tile[i + 2]! / 256 - 32768 : NaN
    }
  }
  return { box, columns, rows, heights: values }
}

/** Light from where the sun is, over the map and along a run, at any time of today. */
export function setUpSun(pack: ResortPack, heights: Heights, views: Switcher, modest: () => boolean) {
  const [south, west, north, east] = pack.terrain
  const middle = { lat: (south + north) / 2, lon: (west + east) / 2 }
  let grid: Promise<HeightGrid> | null = null
  const ready = () => (grid ??= readHeights(heights, [south - AROUND, west - AROUND * 1.4, north + AROUND, east + AROUND * 1.4]))

  // The resort's own clock and day, even when looked at from another country.
  const clock = (time: number) => clockIn(pack.timeZone, time)
  const today = () => daylight(startOfDay(pack.timeZone, Date.now()), middle)
  /** Within today's daylight, on whole minutes. */
  const clamp = (time: number, day: { rise: number; set: number }) => Math.min(day.set, Math.max(day.rise, Math.round(time / MINUTE) * MINUTE))

  const canvas = document.createElement('canvas')
  /**
   * Each picture of the shade, by grid size and minute, once worked out. The whole day is worked out in the
   * background as soon as the sun is shown: the time asked for first, then every ten minutes roughly (a coarse
   * grid, a quarter of the work), then finely where the phone can afford it. So moving the slider only swaps
   * pictures, and a time not worked out yet shows the nearest one that is, until its own comes.
   */
  const frames = new Map<string, string>()
  // Chosen once, so pictures already made stay of use.
  let chosen: number | null = null
  const size = () => (chosen ??= modest() ? COARSE : FINE)
  /** The grid sizes in use, roughest first. */
  const sizes = () => [...new Set([COARSE, size()])]
  const keyOf = (time: number, metres = size()) => `${metres}:${Math.round(time / MINUTE)}`
  let wanted: number | null = null
  let shown: string | null = null
  let painting: number | null = null
  let ahead: number[] = []
  let working: string | null = null
  let worker: Promise<{ ask: (time: number, metres: number) => void } | null> | null = null

  const show = (url: string) => {
    if (url === shown) return
    shown = url
    painting ??= requestAnimationFrame(() => {
      painting = null
      if (wanted !== null && shown) views.showShade({ url: shown, box: pack.terrain })
    })
  }
  const picture = (shade: Uint8Array, columns: number) => {
    const rows = shade.length / columns
    canvas.width = columns
    canvas.height = rows
    const context = canvas.getContext('2d')!
    const image = context.createImageData(columns, rows)
    shade.forEach((dark, i) => {
      if (dark) image.data.set(SHADE, i * 4)
    })
    context.putImageData(image, 0, 0)
    return canvas.toDataURL()
  }
  /** The best picture there is for a time: its own, finest first, or else the nearest time's, finest when as near. */
  const bestFrame = (time: number) => {
    let best: [gap: number, metres: number, url: string] | null = null
    for (const [key, url] of frames) {
      const [metres, minute] = key.split(':').map(Number) as [number, number]
      const gap = Math.abs(minute * MINUTE - time)
      if (!best || gap < best[0] || (gap === best[0] && metres < best[1])) best = [gap, metres, url]
    }
    return best?.[2] ?? null
  }
  /** What to work out next: the time wanted, roughly then finely; then the rest of the day the same way. */
  const nextJob = (): [time: number, metres: number] | undefined => {
    const [rough, fine] = [sizes()[0]!, sizes().at(-1)!]
    if (wanted !== null) {
      if (!frames.has(keyOf(wanted, rough))) return [wanted, rough]
      if (!frames.has(keyOf(wanted, fine))) return [wanted, fine]
    }
    for (const metres of sizes()) {
      const time = ahead.find((each) => !frames.has(keyOf(each, metres)))
      if (time !== undefined) return [time, metres]
    }
    return undefined
  }
  /** Asks for the next picture needed, one at a time. */
  const next = () => {
    if (working || !worker) return
    void worker.then((helper) => {
      if (!helper || working) return
      const job = nextJob()
      if (!job) return
      working = keyOf(...job)
      helper.ask(...job)
    })
  }
  const arrived = (time: number, metres: number, url: string) => {
    frames.set(keyOf(time, metres), url)
    working = null
    if (wanted !== null) {
      const best = bestFrame(wanted)
      if (best) show(best)
    }
    next()
  }
  /** The helper that works the shade out off the page; or, where there can't be one, the page itself. */
  const start = () =>
    (worker ??= ready().then((grid) => {
      const setUp: SunSetUp = { grid, box: pack.terrain, place: middle }
      /** Which grid size a picture this many columns across was worked out on. */
      const metresFor = (columns: number) => sizes().find((metres) => cells(pack.terrain, metres)[0] === columns) ?? size()
      try {
        const helper = new Worker(new URL('./sun-worker.ts', import.meta.url), { type: 'module' })
        helper.addEventListener('message', ({ data }: MessageEvent<SunAnswer>) => arrived(data.time, metresFor(data.columns), picture(data.shade, data.columns)))
        helper.postMessage(setUp)
        return {
          ask: (time: number, metres: number) => {
            const [columns, rows] = cells(pack.terrain, metres)
            const ask: SunAsk = { time, columns, rows }
            helper.postMessage(ask)
          },
        }
      } catch {
        return {
          ask: (time: number, metres: number) => {
            const [columns, rows] = cells(pack.terrain, metres)
            setTimeout(() => arrived(time, metres, picture(shadeOver(pack.terrain, columns, rows, grid, sunAt(time, middle)), columns)))
          },
        }
      }
    }))

  /** Shows the shade at this time, or none. */
  const shadeAt = (time: number | null) => {
    wanted = time
    if (time === null) {
      if (painting !== null) cancelAnimationFrame(painting)
      painting = null
      shown = null
      views.showShade(null)
      return
    }
    const day = today()
    // The whole day, every ten minutes, nearest this time first.
    if (day && ahead.length === 0) {
      for (let at = day.rise; at <= day.set; at += EVERY * MINUTE) ahead.push(clamp(at, day))
      ahead.sort((a, b) => Math.abs(a - time) - Math.abs(b - time))
    }
    const url = bestFrame(time)
    if (url) show(url)
    void start()
    next()
  }

  // Over the whole map, from the map settings.
  const bar = byId('sun-bar')
  const slider = byId('sun-time') as HTMLInputElement
  const toggle = byId('sun-switch') as HTMLInputElement
  let mapTime: number | null = null
  const setSlider = (input: HTMLInputElement, time: number, day: { rise: number; set: number }) => {
    input.min = String(day.rise)
    input.max = String(day.set)
    input.step = String(5 * MINUTE)
    input.value = String(time)
    input.style.setProperty('--at', String((time - day.rise) / (day.set - day.rise || 1)))
    input.setAttribute('aria-valuetext', clock(time))
  }
  const showMapTime = (time: number) => {
    const day = today()
    if (!day) return
    mapTime = clamp(time, day)
    setSlider(slider, mapTime, day)
    byId('sun-clock').textContent = clock(mapTime)
    if (!run) shadeAt(mapTime)
  }
  const setMapSun = (on: boolean) => {
    toggle.checked = on
    bar.hidden = !on
    if (on) return showMapTime(Date.now())
    mapTime = null
    if (!run) shadeAt(null)
  }
  toggle.addEventListener('change', () => setMapSun(toggle.checked))
  slider.addEventListener('input', () => showMapTime(Number(slider.value)))
  byId('sun-now').addEventListener('click', () => showMapTime(Date.now()))
  byId('sun-off').addEventListener('click', () => setMapSun(false))

  // Along one run, from its card.
  const runSlider = byId('line-sun-time') as HTMLInputElement
  const say = byId('line-sun-say')
  const read = byId('line-sun-read')
  let run: { points: LatLon[]; times: number[]; shares: number[] } | null = null
  /** Which of the run's checks is nearest a time. */
  const nearest = (time: number) => Math.max(0, Math.min(run!.times.length - 1, Math.round((time - run!.times[0]!) / (EVERY * MINUTE))))
  /** The map's shade follows the run's slider only once it is touched. */
  const showRunTime = (time: number, shade = true) => {
    const day = today()
    if (!run || !day) return
    const at = clamp(time, day)
    setSlider(runSlider, at, day)
    const share = run.shares[nearest(at)]!
    read.textContent = `${clock(at)}: ${t(share >= 0.75 ? 'in the sun' : share >= 0.25 ? 'partly in the sun' : 'in the shade')}`
    runSlider.setAttribute('aria-valuetext', read.textContent)
    if (shade) shadeAt(at)
  }
  runSlider.addEventListener('input', () => showRunTime(Number(runSlider.value)))

  return {
    /** Works out the sun along a run whose card has opened, or stops when it closes. */
    showRun(points: LatLon[] | null) {
      run = null
      byId('line-sun').hidden = points === null
      if (!points) return shadeAt(mapTime)
      const day = today()
      if (!day) {
        say.textContent = t('No sun today')
        return
      }
      const first = Math.ceil(day.rise / (EVERY * MINUTE)) * EVERY * MINUTE
      const times = Array.from({ length: Math.floor((day.set - first) / (EVERY * MINUTE)) + 1 }, (_, i) => first + i * EVERY * MINUTE)
      say.textContent = t('Working out the sun…')
      read.textContent = ''
      void ready().then((heightGrid) => {
        const shares = sunAlong(heightGrid, points, times, middle)
        run = { points, times, shares }
        const spells = sunnySpells(times, shares)
        say.textContent = spells.length ? t('Sun {times}', { times: spells.map(([from, to]) => `${clock(from)}–${clock(to)}`).join(', ') }) : t('In the shade all day')
        // The track shows the day: bright where the run is in the sun.
        const span = day.set - day.rise
        const stops = times.map((time, i) => `${shares[i]! >= 0.5 ? 'var(--sunny)' : 'var(--shady)'} ${(((time - day.rise) / span) * 100).toFixed(1)}%`)
        runSlider.style.setProperty('--day', `linear-gradient(90deg, ${stops.join(', ')})`)
        // The same, for a slider the phone draws itself.
        const style = getComputedStyle(document.documentElement)
        const [sunny, shady] = ['--sunny', '--shady'].map((name) => style.getPropertyValue(name).trim())
        runSlider.dataset['track'] = times.map((time, i) => `${shares[i]! >= 0.5 ? sunny : shady} ${((time - day.rise) / span).toFixed(3)}`).join(', ')
        showRunTime(mapTime ?? Date.now(), mapTime !== null)
      })
    },
  }
}
