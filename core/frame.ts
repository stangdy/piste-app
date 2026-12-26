import type { LatLon } from './types.ts'

/** How a map camera sees the ground. Angles in degrees; sizes in screen pixels. */
export interface View {
  /** Direction at the top of the screen. */
  bearing: number
  /** 0 looks straight down. */
  pitch: number
  /** The whole map's size. */
  width: number
  height: number
  /** Where the camera's centre goes: the middle of what the controls leave free. */
  padding: { top: number; bottom: number; left: number; right: number }
  /** Top to bottom. */
  fov?: number
}

/** The rectangle the points must fit in, as distances from the map's edges. Pixels. */
export interface Room {
  top: number
  bottom: number
  left: number
  right: number
}

/** A point of ground, with its height above sea level where known. Metres. */
export interface Spot extends LatLon {
  ele?: number
}

/** The map library's own field of view. Degrees. */
const FOV = 36.87
/** Pixels across the world at zoom 0, around the equator. */
const WORLD = 512
const EARTH = 40_075_016.686
const RAD = Math.PI / 180
const TRIES = 40

/**
 * The centre and zoom that fit the points into the room on a map leaning back, where the far end
 * looks smaller than the near one. Map libraries fit as if looking straight down, which leaves a
 * tilted map zoomed far out, with what was chosen small and off to one side.
 * Maps aim at the ground under their centre, which may be well above or below the points, and
 * that moves them up or down the screen: `groundAt` says how high the ground is, where known.
 */
export function frameTilted(
  spots: readonly Spot[],
  view: View,
  room: Room,
  maxZoom = 22,
  groundAt: (at: LatLon) => number | undefined = () => undefined,
): { centre: LatLon; zoom: number; wide: number; tall: number } | null {
  if (spots.length === 0) return null
  const lat0 = spots.reduce((sum, { lat }) => sum + lat, 0) / spots.length
  const lon0 = spots.reduce((sum, { lon }) => sum + lon, 0) / spots.length
  const across = Math.cos(lat0 * RAD) * (EARTH / 360)
  const along = EARTH / 360
  const heights = spots.flatMap(({ ele }) => (ele === undefined ? [] : [ele]))
  const middleHeight = heights.length ? (Math.min(...heights) + Math.max(...heights)) / 2 : 0
  // East and north, in metres from the middle, turned so that up the screen is up.
  const b = view.bearing * RAD
  const toLatLon = (x: number, y: number): LatLon => ({
    lat: lat0 - (x * Math.sin(b) + y * Math.cos(b)) / along,
    lon: lon0 + (x * Math.cos(b) - y * Math.sin(b)) / across,
  })
  const ground = spots.map(({ lat, lon, ele }) => {
    const [east, north] = [(lon - lon0) * across, (lat - lat0) * along]
    return { x: east * Math.cos(b) - north * Math.sin(b), y: -(east * Math.sin(b) + north * Math.cos(b)), z: (ele ?? middleHeight) - middleHeight }
  })

  const t = view.pitch * RAD
  const distance = (0.5 / Math.tan(((view.fov ?? FOV) * RAD) / 2)) * view.height
  const principal = {
    x: (view.padding.left + view.width - view.padding.right) / 2,
    y: (view.padding.top + view.height - view.padding.bottom) / 2,
  }
  /** Where the points land with the camera on this spot of ground, at this zoom. */
  const project = (cx: number, cy: number, zoom: number) => {
    const scale = (WORLD * 2 ** zoom) / EARTH / Math.cos(lat0 * RAD)
    const below = (groundAt(toLatLon(cx, cy)) ?? middleHeight) - middleHeight
    let [left, right, top, bottom] = [Infinity, -Infinity, Infinity, -Infinity]
    for (const point of ground) {
      const [x, y, z] = [(point.x - cx) * scale, (point.y - cy) * scale, (point.z - below) * scale]
      // The camera sits behind and above the centre, looking at it.
      const depth = distance - y * Math.sin(t) - z * Math.cos(t)
      if (depth <= 1) return null
      const sx = principal.x + (distance * x) / depth
      const sy = principal.y + (distance * (y * Math.cos(t) - z * Math.sin(t))) / depth
      ;[left, right, top, bottom] = [Math.min(left, sx), Math.max(right, sx), Math.min(top, sy), Math.max(bottom, sy)]
    }
    return { left, right, top, bottom, scale }
  }

  const [want, wantTall] = [view.width - room.left - room.right, view.height - room.top - room.bottom]
  if (want <= 0 || wantTall <= 0) return null
  const goal = { x: (room.left + view.width - room.right) / 2, y: (room.top + view.height - room.bottom) / 2 }
  // Start from the fit looking straight down, then put right what leaning back does to it.
  const xs = ground.map(({ x }) => x)
  const ys = ground.map(({ y }) => y)
  const [wide, tall] = [Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)]
  const metres = Math.max(wide / want, tall / wantTall, 1e-3)
  let zoom = Math.min(maxZoom, Math.log2(EARTH * Math.cos(lat0 * RAD) / (WORLD * metres)))
  let size = { wide: 0, tall: 0 }
  let [cx, cy] = [(Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...ys) + Math.max(...ys)) / 2]
  for (let i = 0; i < TRIES; i++) {
    const seen = project(cx, cy, zoom)
    if (!seen) {
      zoom -= 0.5
      continue
    }
    size = { wide: seen.right - seen.left, tall: seen.bottom - seen.top }
    const fits = Math.min(want / Math.max(1, size.wide), wantTall / Math.max(1, size.tall))
    const [dx, dy] = [(seen.left + seen.right) / 2 - goal.x, (seen.top + seen.bottom) / 2 - goal.y]
    // Ground further away looks smaller, so a step up the screen is a longer step on the ground.
    cx += dx / seen.scale
    cy += dy / seen.scale / Math.max(0.2, Math.cos(t))
    zoom = Math.min(maxZoom, zoom + Math.log2(fits) * 0.8)
    if (Math.abs(Math.log2(fits)) < 0.01 && Math.hypot(dx, dy) < 1) break
  }
  return { centre: toLatLon(cx, cy), zoom, ...size }
}

/** How far short of a point a ridge may stand without hiding it, and by how much it must rise above the line. Metres. */
const NEAR_END = 60
const CLEARANCE = 15
/**
 * A line of sight is tested every this far, and only this many points along a run or lift: mountains
 * big enough to hide one are far wider, and the test runs while the map is about to move. Metres.
 */
const SIGHT_STEP = 100
const SIGHT_POINTS = 12
/** Looks this close to clear are clear enough. */
const MOSTLY_SEEN = 0.05

/**
 * The share of the points hidden behind higher ground, seen from where the camera sits for this fit.
 * Points and ground whose height isn't known are taken as seen.
 */
export function hiddenShare(spots: readonly Spot[], view: View, fit: { centre: LatLon; zoom: number }, groundAt: (at: LatLon) => number | undefined): number {
  const heighted = spots.filter((spot) => spot.ele !== undefined)
  if (heighted.length === 0) return 0
  // Evenly spread, ends included.
  const known =
    heighted.length <= SIGHT_POINTS
      ? heighted
      : Array.from({ length: SIGHT_POINTS }, (_, i) => heighted[Math.round((i * (heighted.length - 1)) / (SIGHT_POINTS - 1))]!)
  const { lat, lon } = fit.centre
  const [across, along] = [Math.cos(lat * RAD) * (EARTH / 360), EARTH / 360]
  const scale = (WORLD * 2 ** fit.zoom) / EARTH / Math.cos(lat * RAD)
  const away = (0.5 / Math.tan(((view.fov ?? FOV) * RAD) / 2)) * view.height / scale
  const [t, b] = [view.pitch * RAD, view.bearing * RAD]
  const aim = groundAt(fit.centre) ?? known.reduce((sum, spot) => sum + spot.ele!, 0) / known.length
  // Behind the centre, against the way the top of the screen points, and above it.
  const camera = { east: -away * Math.sin(t) * Math.sin(b), north: -away * Math.sin(t) * Math.cos(b), up: aim + away * Math.cos(t) }
  const hidden = known.filter((spot) => {
    const [east, north] = [(spot.lon - lon) * across, (spot.lat - lat) * along]
    const length = Math.hypot(east - camera.east, north - camera.north)
    const steps = Math.max(8, Math.ceil(length / SIGHT_STEP))
    for (let i = 1; i < steps; i++) {
      const share = i / steps
      if (length * (1 - share) < NEAR_END) break
      const [e, n] = [camera.east + (east - camera.east) * share, camera.north + (north - camera.north) * share]
      const ground = groundAt({ lat: lat + n / along, lon: lon + e / across })
      if (ground !== undefined && ground > camera.up + (spot.ele! - camera.up) * share + CLEARANCE) return true
    }
    return false
  })
  return hidden.length / known.length
}

/**
 * Fits the points as `frameTilted` does, leaning back less where a mountain in front would hide
 * them: never further round, so the map keeps facing the way it did.
 */
export function frameInView(
  spots: readonly Spot[],
  view: View,
  room: Room,
  maxZoom = 22,
  groundAt: (at: LatLon) => number | undefined = () => undefined,
  leastPitch = 20,
): { centre: LatLon; zoom: number; pitch: number } | null {
  let best: { centre: LatLon; zoom: number; pitch: number; hidden: number } | null = null
  for (let pitch = view.pitch; pitch >= Math.min(leastPitch, view.pitch); pitch -= 8) {
    const fit = frameTilted(spots, { ...view, pitch }, room, maxZoom, groundAt)
    if (!fit) continue
    const hidden = hiddenShare(spots, { ...view, pitch }, fit, groundAt)
    if (!best || hidden < best.hidden - 0.02) best = { ...fit, pitch, hidden }
    if (hidden <= MOSTLY_SEEN) break
  }
  return best && { centre: best.centre, zoom: best.zoom, pitch: best.pitch }
}

/** Directions tried, as on a compass. Degrees. */
const AROUND = 8
/** A run whose ends differ less than this in height has no uphill to face. Metres. */
const SLOPE = 20
/** A run less than this tall for its width on screen looks squashed flat. */
const FLAT = 0.4

/**
 * The best way round to look at the points, as a piste map is drawn: up the slope, at its face,
 * with nothing in front, large on screen and not squashed flat; turning far from where the map faces only when it
 * is clearly better. Then leaning back less if that still helps, as `frameInView`.
 */
export function frameBest(
  spots: readonly Spot[],
  view: View,
  room: Room,
  maxZoom = 22,
  groundAt: (at: LatLon) => number | undefined = () => undefined,
): { centre: LatLon; zoom: number; pitch: number; bearing: number } | null {
  const known = spots.filter((spot) => spot.ele !== undefined)
  const low = known.reduce<Spot | undefined>((a, b) => (!a || b.ele! < a.ele! ? b : a), undefined)
  const high = known.reduce<Spot | undefined>((a, b) => (!a || b.ele! > a.ele! ? b : a), undefined)
  const up = low && high && high.ele! - low.ele! >= SLOPE ? bearingBetween(low, high) : null
  const turnFrom = (bearing: number) => Math.abs(((bearing - view.bearing + 540) % 360) - 180)
  const tries = [view.bearing, ...Array.from({ length: AROUND }, (_, i) => (i * 360) / AROUND)]
  const looks = tries.flatMap((bearing) => {
    const turned = { ...view, bearing }
    const fit = frameTilted(spots, turned, room, maxZoom, groundAt)
    return fit ? [{ bearing, fit, hidden: hiddenShare(spots, turned, fit, groundAt) }] : []
  })
  if (looks.length === 0) return null
  const largest = Math.max(...looks.map(({ fit }) => fit.zoom))
  const flat = ({ wide, tall }: { wide: number; tall: number }) => Math.max(0, 1 - tall / Math.max(1, wide * FLAT))
  const score = ({ bearing, fit, hidden }: (typeof looks)[number]) =>
    -3 * hidden + (up === null ? 0 : (1 + Math.cos((bearing - up) * RAD)) / 2) + 0.5 * (fit.zoom - largest) - flat(fit) - 0.3 * (turnFrom(bearing) / 180)
  const best = looks.reduce((a, b) => (score(b) > score(a) + 1e-9 ? b : a))
  const leaned = frameInView(spots, { ...view, bearing: best.bearing }, room, maxZoom, groundAt)
  return leaned && { ...leaned, bearing: best.bearing }
}

/** Degrees clockwise from the top of the map, from one point to another. */
function bearingBetween(from: LatLon, to: LatLon): number {
  const east = (to.lon - from.lon) * Math.cos(((from.lat + to.lat) / 2) * RAD)
  const north = to.lat - from.lat
  return ((Math.atan2(east, north) / RAD) + 360) % 360
}
