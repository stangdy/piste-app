import { describe, expect, it } from 'vitest'
import { frameBest, frameInView, frameTilted, hiddenShare, type Spot, type View } from '../../core/frame.ts'

const room = { top: 60, bottom: 400, left: 40, right: 40 }
const flat: View = { bearing: 0, pitch: 0, width: 400, height: 860, padding: { top: 0, bottom: 0, left: 0, right: 0 } }
/** A run about 1.2 km long, heading down towards the north-west. */
const run: Spot[] = [
  { lat: 45.570, lon: 6.900, ele: 2100 },
  { lat: 45.574, lon: 6.896, ele: 1950 },
  { lat: 45.578, lon: 6.890, ele: 1800 },
]

/** Where the points land, worked out independently in the way the map library does. */
/** `aim` is the height of the ground the camera looks at: by default, the middle of the points' heights. */
function onScreen(spots: Spot[], view: View, centre: { lat: number; lon: number }, zoom: number, aim?: number) {
  const scale = (512 * 2 ** zoom) / 40_075_016.686 / Math.cos((centre.lat * Math.PI) / 180)
  const d = (0.5 / Math.tan((36.87 * Math.PI) / 360)) * view.height
  const [t, b] = [(view.pitch * Math.PI) / 180, (view.bearing * Math.PI) / 180]
  const mid = aim ?? (Math.min(...spots.map((s) => s.ele!)) + Math.max(...spots.map((s) => s.ele!))) / 2
  return spots.map(({ lat, lon, ele }) => {
    const e = (lon - centre.lon) * Math.cos((centre.lat * Math.PI) / 180) * (40_075_016.686 / 360) * scale
    const n = (lat - centre.lat) * (40_075_016.686 / 360) * scale
    const [x, y, z] = [e * Math.cos(b) - n * Math.sin(b), -(e * Math.sin(b) + n * Math.cos(b)), (ele! - mid) * scale]
    const depth = d - y * Math.sin(t) - z * Math.cos(t)
    return { x: view.width / 2 + (d * x) / depth, y: (view.padding.top + view.height - view.padding.bottom) / 2 + (d * (y * Math.cos(t) - z * Math.sin(t))) / depth }
  })
}

describe('frameTilted', () => {
  it('fills the room, centred in it, on a flat map', () => {
    const fit = frameTilted(run, flat, room)!
    const points = onScreen(run, flat, fit.centre, fit.zoom)
    const [ys, xs] = [points.map((p) => p.y), points.map((p) => p.x)]
    expect((Math.min(...ys) + Math.max(...ys)) / 2).toBeCloseTo((60 + 860 - 400) / 2, 0)
    expect((Math.min(...xs) + Math.max(...xs)) / 2).toBeCloseTo(200, 0)
    // One way or the other, it reaches the room's edges.
    expect(Math.max((Math.max(...ys) - Math.min(...ys)) / 400, (Math.max(...xs) - Math.min(...xs)) / 320)).toBeCloseTo(1, 2)
  })

  it('still fills the room when the map leans back and turns', () => {
    for (const [pitch, bearing] of [[50, 100], [66, 100], [66, 280], [30, 0]] as const) {
      const view = { ...flat, pitch, bearing, padding: { top: 70, bottom: 380, left: 0, right: 0 } }
      const fit = frameTilted(run, view, room)!
      const points = onScreen(run, view, fit.centre, fit.zoom)
      const [ys, xs] = [points.map((p) => p.y), points.map((p) => p.x)]
      for (const y of ys) expect(y).toBeGreaterThan(60 - 2)
      for (const y of ys) expect(y).toBeLessThan(860 - 400 + 2)
      for (const x of xs) expect(x).toBeGreaterThan(40 - 2)
      for (const x of xs) expect(x).toBeLessThan(400 - 40 + 2)
      const used = Math.max((Math.max(...ys) - Math.min(...ys)) / 400, (Math.max(...xs) - Math.min(...xs)) / 320)
      expect(used).toBeGreaterThan(0.97)
    }
  })

  it('zooms in closer than a fit looking straight down would leave it, when the run points up the screen', () => {
    const view = { ...flat, pitch: 66, bearing: 135 }
    expect(frameTilted(run, view, room)!.zoom).toBeGreaterThan(frameTilted(run, flat, room)!.zoom)
  })

  it('allows for the camera aiming at ground lower than the run', () => {
    const view = { ...flat, pitch: 66, bearing: 100 }
    const valley = 1500
    const fit = frameTilted(run, view, room, 22, () => valley)!
    // Seen from a camera aimed at the valley floor, the run is in the room.
    const points = onScreen(run, view, fit.centre, fit.zoom, valley)
    for (const { y } of points) {
      expect(y).toBeGreaterThan(60 - 2)
      expect(y).toBeLessThan(860 - 400 + 2)
    }
  })

  it('keeps to the largest zoom allowed, and copes with one point or none', () => {
    expect(frameTilted([run[0]!], flat, room, 16)!.zoom).toBe(16)
    expect(frameTilted([], flat, room)).toBeNull()
    expect(frameTilted(run, flat, { ...room, top: 500 })).toBeNull()
  })
})

describe('frameInView', () => {
  // A level run 1 km long, east to west, at 1,000 m, seen from the south.
  const level: Spot[] = Array.from({ length: 11 }, (_, i) => ({ lat: 45.58, lon: 6.894 + i * 0.00128, ele: 1000 }))
  const leaning: View = { ...flat, pitch: 66 }
  const metresNorth = (lat: number) => (lat - 45.58) * 111_320
  const plain = () => 1000
  // A ridge 400 m high, 500 m south of the run: between it and a camera low in the south.
  const ridged = ({ lat }: { lat: number }) => (Math.abs(metresNorth(lat) + 500) < 100 ? 1400 : 1000)

  it('sees all of a run on open ground, and keeps the lean asked for', () => {
    const fit = frameInView(level, leaning, room, 16, plain)!
    expect(fit.pitch).toBe(66)
    expect(hiddenShare(level, leaning, fit, plain)).toBe(0)
  })

  it('finds the run hidden behind a ridge when leaning far back', () => {
    const fit = frameTilted(level, leaning, room, 16, ridged)!
    expect(hiddenShare(level, leaning, fit, ridged)).toBe(1)
  })

  it('leans back less, until the ridge no longer hides it', () => {
    const fit = frameInView(level, leaning, room, 16, ridged)!
    expect(fit.pitch).toBeLessThan(66)
    expect(fit.pitch).toBeGreaterThanOrEqual(20)
    expect(hiddenShare(level, { ...leaning, pitch: fit.pitch }, fit, ridged)).toBeLessThanOrEqual(0.05)
  })

  it('checks a long run at a dozen points, every 100 m, and still finds the ridge', () => {
    // The same run, with ten times the points.
    const dense: Spot[] = Array.from({ length: 101 }, (_, i) => ({ lat: 45.58, lon: 6.894 + i * 0.000128, ele: 1000 }))
    const fit = frameTilted(dense, leaning, room, 16, ridged)!
    let asked = 0
    const counted = (at: { lat: number; lon: number }) => {
      asked++
      return ridged(at)
    }
    expect(hiddenShare(dense, leaning, fit, counted)).toBe(1)
    // A dozen lines of sight, each a few kilometres long, tested every 100 m (and once at the centre).
    expect(asked).toBeLessThanOrEqual(12 * 60 + 1)
  })

  it('takes the clearest look it can when nothing is clear', () => {
    const wall = ({ lat }: { lat: number }) => (Math.abs(metresNorth(lat) + 300) < 100 ? 9000 : 1000)
    const fit = frameInView(level, leaning, room, 16, wall)!
    expect(fit.pitch).toBe(66)
  })
})

describe('frameBest', () => {
  const leaning: View = { ...flat, pitch: 66 }
  const plain = () => 1000
  const difference = (a: number, b: number) => Math.abs(((a - b + 540) % 360) - 180)
  // About 1 km long, east to west, climbing 300 m to the east.
  const climbing: Spot[] = Array.from({ length: 11 }, (_, i) => ({ lat: 45.58, lon: 6.894 + i * 0.00128, ele: 1000 + i * 30 }))

  it('looks up the slope, at its face, as a piste map does', () => {
    const fit = frameBest(climbing, leaning, room, 16, plain)!
    expect(difference(fit.bearing, 90)).toBeLessThanOrEqual(45)
    const falling = climbing.map((spot, i) => ({ ...spot, ele: 1300 - i * 30 }))
    expect(difference(frameBest(falling, leaning, room, 16, plain)!.bearing, 270)).toBeLessThanOrEqual(45)
  })

  it('with no slope to face, lays a run along the tall screen, turning the shorter way', () => {
    const level = climbing.map((spot) => ({ ...spot, ele: 1000 }))
    expect(frameBest(level, { ...leaning, bearing: 30 }, room, 16, plain)!.bearing).toBe(90)
    expect(frameBest(level, { ...leaning, bearing: 240 }, room, 16, plain)!.bearing).toBe(270)
  })

  it('looks from another side when a mountain stands in front', () => {
    // A wall 500 m west of the run, between it and a camera looking east up the slope.
    const wall = ({ lon }: { lon: number }) => (Math.abs(lon - (6.894 - 0.0065)) < 0.0013 ? 3000 : 1000)
    const fit = frameBest(climbing, leaning, room, 16, wall)!
    expect(difference(fit.bearing, 90)).toBeGreaterThan(45)
    expect(hiddenShare(climbing, { ...leaning, bearing: fit.bearing, pitch: fit.pitch }, fit, wall)).toBeLessThanOrEqual(0.05)
  })

  it('turns to a short run that would be squashed flat, though it is as large as it may be from any side', () => {
    const short: Spot[] = Array.from({ length: 5 }, (_, i) => ({ lat: 45.58, lon: 6.894 + i * 0.0003, ele: 1000 }))
    const fit = frameBest(short, leaning, room, 16, plain)!
    expect(difference(fit.bearing, 90) % 180).toBeLessThanOrEqual(45)
    const { wide, tall } = frameTilted(short, { ...leaning, bearing: fit.bearing, pitch: fit.pitch }, room, 16, plain)!
    expect(tall / wide).toBeGreaterThan(0.2)
  })
})
