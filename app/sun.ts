import type { Box, ResortPack } from '../core/resort.ts'
import { t } from './i18n.ts'
import { clockIn, startOfDay } from '../core/clock.ts'
import { daylight, shadeOver, sunAlong, sunAt, sunnySpells, type HeightGrid } from '../core/sun.ts'
import type { LatLon } from '../core/types.ts'
import { byId } from './dom.ts'
import type { Heights } from './resorts.ts'
import type { Switcher } from './views/switcher.ts'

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
  let painting: number | null = null
  let wanted: number | null = null
  /** Shows the shade at this time, or none. Only the latest of quick changes is drawn. */
  const shadeAt = (time: number | null) => {
    wanted = time
    if (time === null) {
      if (painting !== null) cancelAnimationFrame(painting)
      painting = null
      views.showShade(null)
      return
    }
    painting ??= requestAnimationFrame(() => {
      painting = null
      const at = wanted
      if (at === null) return
      void ready().then((heightGrid) => {
        if (wanted !== at) return
        const [columns, rows] = cells(pack.terrain, modest() ? COARSE : FINE)
        const shade = shadeOver(pack.terrain, columns, rows, heightGrid, sunAt(at, middle))
        canvas.width = columns
        canvas.height = rows
        const context = canvas.getContext('2d')!
        const picture = context.createImageData(columns, rows)
        shade.forEach((dark, i) => {
          if (dark) picture.data.set(SHADE, i * 4)
        })
        context.putImageData(picture, 0, 0)
        views.showShade({ url: canvas.toDataURL(), box: pack.terrain })
      })
    })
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
        showRunTime(mapTime ?? Date.now(), mapTime !== null)
      })
    },
  }
}
