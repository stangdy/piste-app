import { LngLat, Map, Marker, setWorkerUrl, type Coordinates, type GeoJSONSource, type ImageSource, type MapMouseEvent, type MapTouchEvent, type PaddingOptions, type StyleSpecification } from 'maplibre-gl'
import { boxWith, cameraAway, sameCamera, viewInside } from '../../core/inside.ts'
import { leanOver } from '../../core/ride-over.ts'
import { t } from '../i18n.ts'
import { throughStore } from './stored-maps.ts'
import 'maplibre-gl/dist/maplibre-gl.css'
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url'
import { frameBest, frameInView, hiddenShare, type Room, type Spot } from '../../core/frame.ts'
import { circle, destination, distance } from '../../core/geo.ts'
import { normalise, turnBetween, turnTowards } from '../../core/heading.ts'
import type { Box, ResortPack } from '../../core/resort.ts'
import type { Piece } from '../../core/route.ts'
import { heightOn, type HeightGrid } from '../../core/sun.ts'
import type { Fix, LatLon } from '../../core/types.ts'
import type { Drawing } from './scenery.ts'
import { BADGE_SCALE, drawBadge } from './badges.ts'
import { ARROW, drawArrow, fadeOf, feature, glowAt, position, REACH_STATE, routeFeatures } from './layers.ts'
import { RANK } from '../../core/reach.ts'
import type { Difficulty } from '../../core/graph.ts'

// Bundled with the app so that the map also works offline.
setWorkerUrl(workerUrl)


/** Room kept on the right when fitting something in view, for the buttons there. Pixels. */
const SIDE = 84
/** A run or lift this small is hard to make out from the usual height; one this large never is. Metres across. */
const [SMALL, LARGE] = [200, 700]
/** How far in the map goes for each, and how far it leans back. */
const [CLOSE, USUAL] = [{ zoom: 17.4, lean: 40 }, { zoom: 16, lean: 66 }]
/** How near the edge a friend being followed may get. Pixels. */
const EDGE = 70
export interface Camera {
  centre: LatLon
  zoom: number
  /** The compass direction at the top of the screen, or null for the view's own normal way up. */
  bearing: number | null
}
/** What a projection translates. Direction is simpler, and handled here. */
type Aim = Omit<Camera, 'bearing'>

/** How a view is set up, apart from where it points. */
export interface Pose {
  /** Leaned back to show the mountain's shape, on maps that can. */
  tilted: boolean
  /** Puts the centre low on the screen, leaving more room for the way ahead. */
  low: boolean
}

/** A place someone pointed at, and how far their finger could have missed by, in metres. */
export interface Pointed {
  at: LatLon
  reach: number
}

/** One way of looking at the resort. The piste map and the real map are both one of these. */
export interface MapView {
  readonly container: HTMLElement
  camera(): Camera
  /** Moves there over this many milliseconds. */
  look(camera: Camera, over?: number): void
  /** Moves part of the way there, at once. Called with every frame, this follows something smoothly. */
  approach(camera: Camera, share: number): void
  /** Moves the dot and its beam only, which is quick enough to do with every frame. */
  moveDot(fix: Fix): void
  /** Turns on the spot. */
  turn(bearing: Camera['bearing'], over?: number): void
  /** Where north is on screen now, in degrees clockwise from up. */
  north(): number
  /** Null takes it away. */
  showPosition(fix: Fix | null): void
  /** Points a beam from the position the way the user faces: degrees clockwise from north, or null to hide it. */
  showHeading(degrees: number | null): void
  pose(pose: Pose, over?: number): void
  /** Fits these lines between the controls, the map's normal way up. Space taken at the top and bottom is in pixels. */
  frame(paths: LatLon[][], space: { top: number; bottom: number }, over?: number): void
  /** Brings a moving place back to the middle of the free space, once it nears the edge of it. */
  chase(at: LatLon, space: { top: number; bottom: number }, over: number): void
  /** Moves the map just enough to bring a place out from under the controls. */
  reveal(at: LatLon, space: { top: number; bottom: number }, over?: number): void
  /** Shows a pin, or takes it away. */
  showPin(at: LatLon | null): void
  /** Marks where a route ends, or takes the mark away. */
  showDestination(at: LatLon | null): void
  /** Runs a glow once along a path, from its start to its finish, to show which way it goes. */
  glow(path: LatLon[]): void
  /** Shows friends where they last were. An empty list takes them away. */
  showFriends(friends: FriendMark[]): void
  /** Calls back when someone presses and holds the map, or drags the pin somewhere. */
  onPoint(listener: (place: Pointed) => void): void
  /** Calls back when someone taps the map once. */
  onTap(listener: (place: Pointed) => void): void
  /** Marks a spot on a run, or takes the mark away. */
  showSpot(at: LatLon | null): void
  /** The place in the middle of the view. */
  middle(): Pointed
  /** Highlights a run or a lift. An empty list clears it. */
  showPath(paths: LatLon[][]): void
  /** Shows a route, with the part already covered in grey, and fades everything else. Empty lists clear it. */
  showRoute(ahead: Piece[], done: LatLon[][]): void
  /** Names are left off in the small inset, where they would only be clutter. */
  showNames(on: boolean): void
  showLayers(ids: string[], on: boolean): void
  /** Adds something of the app's own to the map, or takes it away. The small inset leaves it out. */
  showDrawing(drawing: Drawing | null): void
  /** Darkens the parts of the mountain in shade: a picture stretched over a box. Null takes it away. */
  showShade(shade: Shade | null): void
  /** Greys back runs harder than this, and the lifts on these lines. */
  showReach(hardest: Difficulty, beyond: ReadonlySet<number>): void
  /** Calls back with the milliseconds between one picture and the next, while the map moves. */
  onFrame(listener: (took: number) => void): void
  onMove(listener: (byUser: boolean) => void): void
  /** Call after the container changes size. */
  resize(): void
}

/** A friend on the map. Tapping one is handled by whoever listens for clicks on `.friend`. */
export interface FriendMark {
  id: string
  name: string
  at: LatLon
  /** Sent a while ago, so drawn faded. */
  old: boolean
  /** How long to take getting there from where it was: 0 to be there at once. Milliseconds. */
  glide?: number
}

/** A picture of where the shade lies, the first row in the north. */
export interface Shade {
  url: string
  box: Box
}

const MAX_ZOOM = 19
/** How long a glow takes to run along a route, in milliseconds, and how far past the finish it goes for its tail to leave, as a share of the route. */
const GLOW_TIME = 1600
const GLOW_PAST = 0.35
/** Low enough to see the peaks against the sky. Two fingers can go lower still. Degrees. */
const TILT = 66
const MOST_TILT = 80
/** On the way somewhere, any lower and the slope behind would hide the skier. */
const TILT_ON_THE_WAY = 52
/** How many places between the camera and what it looks at are checked for a mountain in the way. */
const SIGHTS = 40
/** The most the camera tips as it rides over a mountain, and as it comes back down. Degrees for each level of zoom. */
const RIDE_UP = 70
const RIDE_DOWN = 35
/** How far down the screen the centre moves when low: half of this share of the height. */
const LOW = 0.32
/** Press and hold: this long, without moving further than this. Milliseconds and pixels. */
const HOLD = 500
const STILL = 10
/** Milliseconds. */
const LATE = 50
/** A second tap this soon is a double tap, which zooms. Milliseconds. */
const DOUBLE = 350
/** How far a fingertip can miss by. Pixels. */
const FINGER = 22
const EARTH = 40_075_017
/** How long after a turn of the wheel more may follow. Milliseconds. */
const WHEELING = 200
/** Let go within this many degrees of the normal way up, and the map straightens itself. */
const NEARLY_UPRIGHT = 7
const MARGIN = 0.1
/** How much of the screen, across and down, is kept over the map; the rest may look beyond it. */
const HELD = 0.5

/** As far as the map can be moved: a little beyond the resort, so its edges can be centred. */
export function surroundings({ bbox: [south, west, north, east] }: ResortPack): Box {
  return [south - MARGIN, west - MARGIN, north + MARGIN, east + MARGIN]
}

/** West, south, east, north, as the map library wants it. */
type Bounds = [number, number, number, number]

/** Translates between the real world and what a view shows. */
export interface Projection {
  toView(aim: Aim): Aim
  fromView(aim: Aim): Aim
  /** Where north points before the view is turned at all, in degrees clockwise from up. */
  north: number
  /** Where to draw a position and its accuracy circle, or null if it is off the map. */
  dot(fix: Fix): { at: LatLon; radius: number } | null
  /** Which way a compass direction points in the view, from a spot in the real world. */
  direction(from: LatLon, degrees: number): number
  /** Where a line along runs and lifts is drawn. */
  line(path: LatLon[]): LatLon[]
  /** Where to draw a pin. */
  pin(at: LatLon): LatLon
  /** The real place someone means by a spot in the view, when they could miss by this many metres. */
  pointed(at: LatLon, reach: number): LatLon
}

export interface ViewOptions {
  /** How far the view is turned when it is its normal way up, in degrees. */
  upright: number
  style: StyleSpecification
  /** Shown when the view opens. */
  bounds: Bounds
  maxBounds: Bounds
  maxZoom: number
  padding: PaddingOptions
  projection: Projection
  /** Where the mountain's shape comes from, on maps that can be tilted. */
  heights?: string
  /** The same mountains, all at once and more roughly: the map itself only has the ground it is looking at. */
  shape?: () => Promise<HeightGrid>
  /** Smooths the edges of shapes that stand on the map, at some cost. */
  smooth?: boolean
  /** Changes the address of things the map fetches. */
  address?: (url: string) => string
  /** Nothing beyond this is ever in view, turned or leaning back: the view stops at its edge, or closes in. */
  inside?: Box
}

const TRUE_TO_LIFE: Projection = {
  toView: (aim) => aim,
  fromView: (aim) => aim,
  north: 0,
  dot: (fix) => ({ at: fix, radius: fix.accuracy }),
  direction: (_from, degrees) => degrees,
  line: (path) => path,
  pin: (at) => at,
  pointed: (at) => at,
}

/**
 * A view drawn to scale, opening on all the runs and lifts. `up` is the compass direction
 * at the top: the same on every map, so that switching never turns someone round.
 */
export function createScaleView(container: HTMLElement, pack: ResortPack, up: number, style: StyleSpecification, extras: Pick<ViewOptions, 'heights' | 'shape' | 'address' | 'smooth' | 'inside'> = {}): MapView {
  const [south, west, north, east] = surroundings(pack)
  const points = pack.graph.edges.flatMap((edge) => edge.path)
  const lats = points.map((p) => p.lat)
  const lons = points.map((p) => p.lon)

  return createMapView(container, {
    style,
    upright: up,
    bounds: [Math.min(...lons), Math.min(...lats), Math.max(...lons), Math.max(...lats)],
    maxBounds: [west, south, east, north],
    maxZoom: MAX_ZOOM,
    padding: { top: 150, bottom: 150, left: 24, right: 24 },
    projection: TRUE_TO_LIFE,
    inside: [south, west, north, east],
    ...extras,
  })
}

/** How much of someone's marker still shows while a mountain stands in front of them, as on Apple Maps. */
const COVERED = '0.25'

/** The parts of the map library's own painting that `keepLinesFresh` uses. */
interface Painter {
  renderToTexture?: {
    prepareForRender(style: unknown, zoom: number, moving: boolean): void
    terrain?: { tileManager?: { getRenderableTiles?(): { releaseRTT?(painter: Painter): void }[] } }
  } | null
}

/** The parts of the map library's own camera that riding over a mountain uses. */
interface Steering {
  center: LngLat
  zoom: number
  elevation: number
  bearingInRadians: number
  pitchInRadians: number
}
interface Steered {
  /** Whether a gesture, or the glide after it, has hold of the map. */
  isHoldingElevation?(): boolean
  applyUpdatedState?(view: Steering): void
}

export function createMapView(container: HTMLElement, options: ViewOptions): MapView {
  const { style, bounds, maxBounds, maxZoom, padding, projection, heights, shape, address, upright, smooth = false, inside } = options
  const map = new Map({
    container,
    style: throughStore({ ...style, state: { ...style.state, ...REACH_STATE } }),
    bounds,
    bearing: upright,
    fitBoundsOptions: { padding, bearing: upright },
    maxBounds,
    maxZoom,
    canvasContextAttributes: { antialias: smooth },
    maxPitch: heights ? MOST_TILT : 0,
    ...(address && { transformRequest: (url: string) => ({ url: address(url) }) }),
    dragRotate: false,
    pitchWithRotate: false,
    // The library can only snap to north, so this is done below.
    bearingSnap: 0,
    // The app shows its own credits, clear of the controls.
    attributionControl: false,
  })
  map.touchPitch.disable()
  // Each is asked for once, when it is first wanted.
  map.setMissingStyleImageResolver((id) => {
    if (map.hasImage(id)) return
    if (id === ARROW) return void map.addImage(ARROW, drawArrow(), { pixelRatio: 2 })
    const badge = drawBadge(id)
    if (badge) map.addImage(id, badge, { pixelRatio: BADGE_SCALE })
  })
  if (inside) {
    // Asking the map how it is turned from in here would ask this again, so the last view is noted as it moves.
    const held = (centre: LatLon, zoom: number, bearing: number) => ({ centre, zoom, bearing, width: container.clientWidth * HELD, height: container.clientHeight * HELD })
    let last: { centre: LatLon; zoom: number; bearing: number; lean: number } | null = null
    map.on('move', () => {
      const { lat, lng } = map.getCenter()
      last = { centre: { lat, lon: lng }, zoom: map.getZoom(), bearing: map.getBearing(), lean: map.getPitch() }
    })
    map.setTransformConstrain((lngLat, zoom) => {
      const asked = { centre: { lat: lngLat.lat, lon: lngLat.lng }, zoom }
      const before = last && held(last.centre, last.zoom, last.bearing)
      // Letting go of a mountain only changes what the view is measured from: holding that to the edge would pull
      // the map back under their finger. So it is let be, and from there it can go no further out, or in.
      if (before && last && heights && sameCamera(before, asked, last.lean, container.clientHeight)) return { center: lngLat, zoom }
      const closestIn = Math.max(maxZoom, last?.zoom ?? 0)
      // Only the middle of the screen is held on the map: the edges may look a little way beyond it.
      const kept = viewInside(held(asked.centre, zoom, last?.bearing ?? upright), before ? boxWith(inside, before) : inside, closestIn)
      return { center: new LngLat(kept.centre.lon, kept.centre.lat), zoom: Math.min(closestIn, kept.zoom) }
    })
  }

  /**
   * On a mountain, the library paints the lines and the ground into a picture for each square of it. While the zoom
   * changes it only stretches those, and paints them again one by one once it stops: the runs lag behind the trees
   * and lifts, then change width a square at a time. So all are let go together, each time the zoom has changed by
   * a little, and painted afresh in that frame.
   */
  const REPAINT = 0.1
  let painted = map.getZoom()
  let watched: unknown = null
  const keepLinesFresh = () => {
    const { painter } = map as unknown as { painter?: Painter }
    const drape = painter?.renderToTexture
    // Not on a mountain, or another version of the library, with other names inside: as it was.
    if (!painter || !drape || drape === watched || typeof drape.prepareForRender !== 'function') return
    watched = drape
    const prepare = drape.prepareForRender.bind(drape)
    drape.prepareForRender = (style, zoom, moving) => {
      if (Math.abs(zoom - painted) >= REPAINT) {
        painted = zoom
        for (const tile of drape.terrain?.tileManager?.getRenderableTiles?.() ?? []) tile.releaseRTT?.(painter)
      }
      prepare(style, zoom, moving)
    }
  }
  if (heights) map.on('render', keepLinesFresh)

  /** How far to turn the view itself, for a compass direction to be at the top. */
  const turnFor = (bearing: Camera['bearing']) => (bearing === null ? upright : bearing + projection.north)
  const nearlyUpright = () => Math.abs(turnBetween(upright, map.getBearing())) < NEARLY_UPRIGHT
  const steady = (t: number) => t
  map.on('rotateend', (event) => {
    if (event.originalEvent && nearlyUpright()) map.easeTo({ bearing: upright, duration: 200 })
  })

  /** Part of every move, or a move that interrupts another would leave the map half tilted. */
  let pitch = 0
  let tilted = false
  let low = false
  const space = () => ({ top: low ? container.clientHeight * LOW : 0, bottom: 0, left: 0, right: 0 })
  map.on('pitchend', (event) => {
    if (event.originalEvent && tilted) pitch = map.getPitch()
  })

  /**
   * Zooming out on a mountain, the camera backs away in a straight line, until a ridge stands between it and what
   * they were looking at: the zoom would then be measured from that ridge. So it rides up over the ridge instead,
   * keeping that place in the middle, and comes back down the same way as they zoom in.
   */
  /** How far back it leaned before it rode up. */
  let leaned: number | null = null
  let mountains: HeightGrid | null = null
  const behindUs = (at: LatLon) => (mountains && heightOn(mountains, at)) ?? groundAt(at)
  const rideOver = (view: Steering): Steering => {
    const { center, zoom, elevation } = view
    const by = zoom - map.getZoom()
    if (!tilted || Math.abs(by) < 1e-6) return view
    const now = (view.pitchInRadians * 180) / Math.PI
    const wanted = leaned ?? now
    // Out of a mountain, the library lifts the whole view: seen from the place itself, there is no need.
    const from = by > 0 ? elevation : Math.min(elevation, map.getCenterElevation())
    const away = cameraAway(center.lat, zoom, container.clientHeight)
    const apart = (away * Math.sin((wanted * Math.PI) / 180)) / (SIGHTS - 1)
    const centre = { lat: center.lat, lon: center.lng }
    const behind = (view.bearingInRadians * 180) / Math.PI + 180
    const ground = Array.from({ length: SIGHTS + 1 }, (_, i) => behindUs(i === 0 ? centre : destination(centre, i * apart, behind)))
    const clear = leanOver({ ground, apart, from, away }, wanted)
    const lean = by < 0 ? Math.max(Math.min(clear, now), now + by * RIDE_UP) : Math.max(now, Math.min(clear, now + by * RIDE_DOWN))
    leaned = lean < wanted - 0.01 ? wanted : null
    return { ...view, pitchInRadians: (lean * Math.PI) / 180 }
  }
  if (heights) {
    // Moved by the app, or tipped by hand: that is how far back it leans now.
    for (const start of ['movestart', 'pitchstart'] as const) {
      map.on(start, (event) => {
        if (!event.originalEvent || start === 'pitchstart') leaned = null
      })
    }
    /**
     * Every view a gesture asks for, and the glide after it, passes through here. The library's own way to change a
     * view (`setTransformCameraUpdate`) only changes how it is drawn: on letting go, it would still measure from the ridge.
     */
    const { _camera: camera } = map as unknown as { _camera?: Steered }
    const apply = camera?.applyUpdatedState
    // Another version of the library, with other names inside: the camera goes straight back, as it did.
    if (camera && typeof apply === 'function') {
      camera.applyUpdatedState = (view) => apply.call(camera, camera.isHoldingElevation?.() ? rideOver(view) : view)
    }
  }

  /** Changes whenever something else moves the map, which ends any centring still going on. */
  let moves = 0
  map.on('movestart', (event) => {
    if (event.originalEvent) moves++
  })
  /** Corrections at most, each once everything on its way has arrived. Then however it looks is how it stays. */
  const CORRECTIONS = 3
  /** Where things land on a map leaning back depends on how high the ground is, which arrives with the map. */
  const spotsOf = (points: [number, number][]): Spot[] =>
    points.map(([lon, lat]) => ({ lat, lon, ele: map.queryTerrainElevation([lon, lat]) ?? undefined }))
  const groundAt = ({ lat, lon }: LatLon) => map.queryTerrainElevation([lon, lat]) ?? undefined
  /**
   * The same, each height read once while choosing a view: the lines of sight from each side cross the
   * same ground, and asking the map is slow. To about 20 m, finer than the mountain's shape is known.
   */
  const groundOnce = () => {
    const known = new globalThis.Map<string, number | undefined>()
    return (at: LatLon) => {
      const key = `${Math.round(at.lat * 5000)},${Math.round(at.lon * 3500)}`
      if (!known.has(key)) known.set(key, groundAt(at))
      return known.get(key)
    }
  }
  /**
   * 1 for a beginners' run, 0 for one big enough to stand out by itself, and in between by its size:
   * the smaller it is, the nearer and the higher up it's seen from, or it is lost among trees and houses.
   */
  const smallness = (points: [number, number][]) => {
    const [lons, lats] = [points.map(([lon]) => lon), points.map(([, lat]) => lat)]
    const across = distance({ lat: Math.min(...lats), lon: Math.min(...lons) }, { lat: Math.max(...lats), lon: Math.max(...lons) })
    return Math.max(0, Math.min(1, (LARGE - across) / (LARGE - SMALL)))
  }
  /** How far in to go: not so far that a short run fills the screen. */
  const closest = (points: [number, number][]) => Math.min(maxZoom, USUAL.zoom + (CLOSE.zoom - USUAL.zoom) * Math.min(1, 2 * smallness(points)))
  const tiltedView = (lean = pitch, bearing = upright) => ({ bearing, pitch: lean, width: container.clientWidth, height: container.clientHeight, padding: space() })
  /**
   * Leaning back, how high the ground is also changes where it shows on screen, and that is
   * only known once the map is there. So this looks where these points ended up, and puts it right in one smooth move.
   */
  const settleLeaning = (points: [number, number][], room: Room, lean: number, bearing: number, left = CORRECTIONS) => {
    const mine = moves
    // 'idle' waits for the mountain's shape too, however late it comes.
    map.once('idle', () => {
      if (mine !== moves || !tilted || left === 0) return
      const spots = points.map((each) => map.project(each))
      const [xs, ys] = [spots.map(({ x }) => x), spots.map(({ y }) => y)]
      const [want, wantTall] = [container.clientWidth - room.left - room.right, container.clientHeight - room.top - room.bottom]
      const fits = Math.min(want / Math.max(1, Math.max(...xs) - Math.min(...xs)), wantTall / Math.max(1, Math.max(...ys) - Math.min(...ys)))
      const off = Math.hypot(
        (Math.min(...xs) + Math.max(...xs)) / 2 - (room.left + container.clientWidth - room.right) / 2,
        (Math.min(...ys) + Math.max(...ys)) / 2 - (room.top + container.clientHeight - room.bottom) / 2,
      )
      // The mountains between the camera and the run may only be known now that they have arrived.
      const { lat, lng } = map.getCenter()
      const hidden = hiddenShare(spotsOf(points), tiltedView(lean, bearing), { centre: { lat, lon: lng }, zoom: map.getZoom() }, groundAt)
      if (off < 16 && Math.abs(Math.log2(fits)) < 0.15 && hidden <= 0.05) return
      const fit = frameInView(spotsOf(points), tiltedView(lean, bearing), room, closest(points), groundAt)
      if (!fit) return
      moves++
      map.easeTo({ center: [fit.centre.lon, fit.centre.lat], zoom: fit.zoom, pitch: fit.pitch, duration: fit.pitch === lean ? 450 : 700, easing: (t) => 1 - (1 - t) ** 3 })
      settleLeaning(points, room, fit.pitch, bearing, left - 1)
    })
  }

  /** Moving the map from here would end a gesture before it began. */
  let touched = false
  let wheeled = 0
  for (const start of ['mousedown', 'touchstart'] as const) container.addEventListener(start, () => void (touched = true), { capture: true, passive: true })
  for (const end of ['mouseup', 'touchend', 'touchcancel'] as const) {
    addEventListener(end, (event) => void (touched = 'touches' in event && event.touches.length > 0), { capture: true, passive: true })
  }
  container.addEventListener('wheel', () => void (wheeled = Date.now()), { capture: true, passive: true })

  const you = document.createElement('div')
  you.className = 'you'
  you.setAttribute('aria-hidden', 'true')
  const beam = document.createElement('div')
  beam.className = 'beam'
  you.append(beam)
  const puck = document.createElement('div')
  puck.className = 'puck'
  puck.setAttribute('role', 'img')
  puck.setAttribute('aria-label', t('Your position'))
  const dot = document.createElement('div')
  dot.className = 'position-dot'
  puck.append(dot)
  // The beam lies on the map, so that it keeps pointing the right way when the map turns and tilts.
  // Faint when a ridge stands between them and the camera, as on Apple Maps, but never quite gone.
  const marker = new Marker({ element: you, rotationAlignment: 'map', opacityWhenCovered: COVERED, subpixelPositioning: true })
  // The puck stands up to face them, as on Apple Maps, leaning back a little as the map tilts.
  const standing = new Marker({ element: puck, rotationAlignment: 'viewport', pitchAlignment: 'viewport', opacityWhenCovered: COVERED, subpixelPositioning: true })
  let placed = false
  let latest: Fix | null = null
  let heading: number | null = null
  const aimBeam = () => {
    beam.hidden = heading === null
    if (heading !== null && latest) marker.setRotation(projection.direction(latest, heading))
  }
  aimBeam()
  // On the map, so that friends lean and deepen with it too.
  const leanPuck = () => {
    const tilt = Math.sin((map.getPitch() * Math.PI) / 180)
    container.style.setProperty('--lean', (1 - 0.45 * tilt).toFixed(3))
    container.style.setProperty('--depth', `${(3 + 2.5 * tilt).toFixed(1)}px`)
  }
  leanPuck()
  map.on('pitch', leanPuck)

  const loaded = new Promise<void>((resolve) => {
    map.once('load', () => {
      container.dataset['ready'] = ''
      resolve()
    })
  })

  const pinElement = document.createElement('div')
  pinElement.className = 'pin'
  pinElement.setAttribute('role', 'img')
  pinElement.setAttribute('aria-label', t('Your pin'))
  pinElement.innerHTML = '<svg viewBox="0 0 24 32" aria-hidden="true"><path d="M12 1a11 11 0 0 0-11 11c0 8 11 19 11 19s11-11 11-19A11 11 0 0 0 12 1z"/><circle cx="12" cy="12" r="4"/></svg>'
  const pin = new Marker({ element: pinElement, anchor: 'bottom', draggable: true, opacityWhenCovered: '1' })
  const endElement = document.createElement('div')
  endElement.className = 'pin destination'
  endElement.setAttribute('role', 'img')
  endElement.setAttribute('aria-label', t('Destination'))
  endElement.innerHTML = pinElement.innerHTML
  const end = new Marker({ element: endElement, anchor: 'bottom', opacityWhenCovered: '1' })
  /** The next frame of a glow along the route, while one runs. */
  let glowing = 0
  let pinned = false
  const friendMarkers = new globalThis.Map<string, Marker>()
  /** Friends on their way from one place to the next, so live ones slide along rather than hop. */
  const gliding = new globalThis.Map<string, { marker: Marker; from: [number, number]; to: [number, number]; began: number; over: number }>()
  let glides = 0
  const glideFriends = () => {
    const now = performance.now()
    for (const [id, { marker, from, to, began, over }] of gliding) {
      const share = Math.min(1, (now - began) / over)
      marker.setLngLat([from[0] + (to[0] - from[0]) * share, from[1] + (to[1] - from[1]) * share])
      if (share === 1) gliding.delete(id)
    }
    glides = gliding.size > 0 ? requestAnimationFrame(glideFriends) : 0
  }
  const moveFriend = (id: string, marker: Marker, to: [number, number], over: number) => {
    const going = gliding.get(id)
    if (going && going.to[0] === to[0] && going.to[1] === to[1]) return
    const { lng, lat } = marker.getLngLat()
    if (over === 0) {
      gliding.delete(id)
      return void marker.setLngLat(to)
    }
    if (lng === to[0] && lat === to[1]) return
    gliding.set(id, { marker, from: [lng, lat], to, began: performance.now(), over })
    glides ||= requestAnimationFrame(glideFriends)
  }
  let point = (_place: Pointed) => {}
  const pointedAt = (at: LatLon): Pointed => {
    const { centre, zoom } = projection.fromView({ centre: at, zoom: map.getZoom() })
    const reach = (FINGER * EARTH * Math.cos((centre.lat * Math.PI) / 180)) / (512 * 2 ** zoom)
    return { at: projection.pointed(at, reach), reach }
  }
  pin.on('dragend', () => {
    const { lat, lng } = pin.getLngLat()
    point(pointedAt({ lat, lon: lng }))
  })

  let holding: ReturnType<typeof setTimeout> | undefined
  let pressed = { x: 0, y: 0 }
  /** When the finger came down, and whether that has already dropped a pin. */
  let since = 0
  let dropped = false
  const letGo = () => clearTimeout(holding)
  const press = (event: MapMouseEvent | MapTouchEvent) => {
    letGo()
    if ('points' in event && event.points.length > 1) return
    if ('button' in event.originalEvent && event.originalEvent.button !== 0) return
    if (pinElement.contains(event.originalEvent.target as Node)) return
    since = Date.now()
    dropped = false
    const { lat, lng } = event.lngLat
    const drop = () => {
      dropped = true
      point(pointedAt({ lat, lon: lng }))
    }
    // A busy phone can be late to hear that the finger moved, so give it one more moment.
    holding = setTimeout(() => (holding = setTimeout(drop, LATE)), HOLD)
  }
  // Straight from the page, as the map library says nothing of the finger once a drag has begun.
  const finger = (event: MouseEvent | TouchEvent) => {
    const { clientX: x, clientY: y } = 'touches' in event ? event.touches[0]! : event
    return { x, y }
  }
  const touch = (event: MouseEvent | TouchEvent) => void (pressed = finger(event))
  const slide = (event: MouseEvent | TouchEvent) => {
    const { x, y } = finger(event)
    if (Math.hypot(x - pressed.x, y - pressed.y) > STILL) letGo()
  }
  map.on('mousedown', press)
  map.on('touchstart', press)
  const early = { capture: true, passive: true }
  for (const start of ['mousedown', 'touchstart'] as const) container.addEventListener(start, touch, early)
  for (const along of ['mousemove', 'touchmove'] as const) container.addEventListener(along, slide, early)
  for (const end of ['mouseup', 'touchend', 'touchcancel'] as const) map.on(end, letGo)
  // Gestures only: the map also moves by itself to follow the skier, which is no reason to give up.
  for (const start of ['zoomstart', 'rotatestart'] as const) {
    map.on(start, (event) => {
      if (event.originalEvent) letGo()
    })
  }

  const spotElement = document.createElement('div')
  spotElement.className = 'spot'
  const spot = new Marker({ element: spotElement, opacityWhenCovered: '1' })
  let spotted = false

  let tap = (_place: Pointed) => {}
  let tapping: ReturnType<typeof setTimeout> | undefined
  /** When a finger last came down while a tap was waiting: the click it makes is the second of a double tap. */
  let secondAt = 0
  map.on('click', ({ lngLat: { lat, lng }, originalEvent }) => {
    // A tap on a friend is theirs, not the map's.
    if (dropped || (originalEvent.target as Element | null)?.closest?.('.friend')) return
    // Held long enough, but the phone was too busy to notice in time.
    if (Date.now() - since > HOLD + LATE) return point(pointedAt({ lat, lon: lng }))
    if (Date.now() - secondAt < DOUBLE * 2) {
      secondAt = 0
      return
    }
    if (tapping) {
      clearTimeout(tapping)
      tapping = undefined
      return
    }
    tapping = setTimeout(() => {
      tapping = undefined
      tap(pointedAt({ lat, lon: lng }))
    }, DOUBLE)
  })
  // The map zooms on a double tap by itself, and may keep the second tap from coming here: a
  // finger down again, or the map zooming, means the first tap wasn't meant to pick anything.
  const forget = () => {
    clearTimeout(tapping)
    tapping = undefined
  }
  for (const kind of ['touchstart', 'mousedown'] as const) {
    map.getCanvasContainer().addEventListener(kind, () => {
      if (!tapping) return
      secondAt = Date.now()
      forget()
    }, { passive: true })
  }
  map.on('zoomstart', (event) => {
    if (event.originalEvent) forget()
  })

  let faded = false
  /** The route's paths, where the trees are cleared, and a short mark of them so the work isn't redone. */
  let routePaths: LatLon[][] = []
  let routeMark = ''
  let named = true
  let drawing: Drawing | null = null
  let shadeShown: string | null = null
  /** Leaves out the lines on the ground of lifts whose cables are drawn in the air. */
  const clearGround = () => {
    const away = tilted && named && drawing ? drawing.inTheAir : []
    for (const id of ['lifts', 'lifts-casing']) if (map.getLayer(id)) map.setFilter(id, away.length > 0 ? ['!', ['in', ['get', 'line'], ['literal', away]]] : null)
  }
  const placeDrawing = () =>
    void loaded.then(() => {
      clearGround()
      const on = map.getLayer('scenery') !== undefined
      if (on) map.removeLayer('scenery')
      if (!drawing || !named) return
      drawing.fade(faded)
      drawing.clear(routePaths)
      drawing.shade(shadeShown)
      map.addLayer(drawing.layer, drawing.under)
    })
  const hidden = new Set(style.layers.filter((layer) => layer.layout?.visibility === 'none').map((layer) => layer.id))
  const showLayer = (id: string, on: boolean) =>
    void loaded.then(() => map.setLayoutProperty(id, 'visibility', on ? 'visible' : 'none'))

  return {
    container,
    showLayers(ids, on) {
      for (const id of ids) {
        if (on) hidden.delete(id)
        else hidden.add(id)
        const symbol = style.layers.find((layer) => layer.id === id)?.type === 'symbol'
        showLayer(id, on && (named || !symbol))
      }
    },
    camera() {
      const { lat, lng } = map.getCenter()
      return {
        ...projection.fromView({ centre: { lat, lon: lng }, zoom: map.getZoom() }),
        bearing: nearlyUpright() ? null : normalise(map.getBearing() - projection.north),
      }
    },
    look(camera, over = 0) {
      moves++
      const { centre, zoom } = projection.toView(camera)
      const target = { center: position(centre), zoom: Math.min(zoom, maxZoom), bearing: turnFor(camera.bearing), pitch }
      if (over) map.easeTo({ ...target, duration: over, easing: steady })
      else map.jumpTo(target)
    },
    approach(camera, share) {
      if (touched || Date.now() - wheeled < WHEELING) return
      moves++
      const { centre, zoom } = projection.toView(camera)
      const now = map.getCenter()
      const part = (from: number, to: number) => from + (to - from) * share
      map.jumpTo({
        center: [part(now.lng, centre.lon), part(now.lat, centre.lat)],
        zoom: part(map.getZoom(), Math.min(zoom, maxZoom)),
        bearing: turnTowards(normalise(map.getBearing()), normalise(turnFor(camera.bearing)), share),
        pitch: part(map.getPitch(), pitch),
        padding: { ...space(), top: part(map.getPadding().top ?? 0, space().top) },
      })
    },
    moveDot(fix) {
      latest = fix
      heading = fix.course
      const dot = projection.dot(fix)
      if (dot && placed) for (const each of [marker, standing]) each.setLngLat(position(dot.at))
      aimBeam()
    },
    turn(bearing, over = 0) {
      moves++
      if (over) map.easeTo({ bearing: turnFor(bearing), pitch, duration: over, easing: steady })
      else map.jumpTo({ bearing: turnFor(bearing), pitch })
    },
    north: () => normalise(projection.north - map.getBearing()),
    showPosition(fix) {
      latest = fix
      aimBeam()
      const dot = fix && projection.dot(fix)
      for (const each of [marker, standing]) {
        if (dot) each.setLngLat(position(dot.at))
        if (dot && !placed) each.addTo(map)
        if (!dot) each.remove()
      }
      placed = dot !== null
      void loaded.then(() => {
        const ring = dot ? circle(dot.at, dot.radius).map(position) : []
        map.getSource<GeoJSONSource>('accuracy')!.setData(feature({ type: 'Polygon', coordinates: dot ? [ring] : [] }))
      })
    },
    showHeading(degrees) {
      heading = degrees
      aimBeam()
    },
    showReach(hardest, beyond) {
      void loaded.then(() => {
        map.setGlobalStateProperty('hardest', RANK[hardest])
        map.setGlobalStateProperty('beyond', [...beyond])
      })
    },
    showShade(shade) {
      // A drawing that isn't to scale can't take a picture laid over the real world.
      if (projection !== TRUE_TO_LIFE) return
      // What stands on the mountain is shaded too.
      shadeShown = shade?.url ?? null
      drawing?.shade(shadeShown)
      void loaded.then(() => {
        const source = map.getSource<ImageSource>('sunlight')
        // The white of the open slopes would shine through the shade, so it goes while the sun is shown.
        if (map.getLayer('areas')) map.setLayoutProperty('areas', 'visibility', shade ? 'none' : 'visible')
        if (!shade) {
          if (map.getLayer('sunlight')) map.setLayoutProperty('sunlight', 'visibility', 'none')
          return
        }
        const [south, west, north, east] = shade.box
        const coordinates: Coordinates = [[west, north], [east, north], [east, south], [west, south]]
        if (source) void source.updateImage({ url: shade.url, coordinates })
        else map.addSource('sunlight', { type: 'image', url: shade.url, coordinates })
        if (!map.getLayer('sunlight')) {
          map.addLayer({ id: 'sunlight', type: 'raster', source: 'sunlight', paint: { 'raster-fade-duration': 0, 'raster-resampling': 'linear' } }, map.getLayer('runs') ? 'runs' : undefined)
        }
        map.setLayoutProperty('sunlight', 'visibility', 'visible')
      })
    },
    showPath(paths) {
      const coordinates = paths.map((path) => projection.line(path).map(position))
      void loaded.then(() => map.getSource<GeoJSONSource>('path')!.setData(feature({ type: 'MultiLineString', coordinates })))
    },
    showRoute(ahead, done) {
      const drawn = routeFeatures(ahead.map((piece) => ({ ...piece, path: projection.line(piece.path) })), done.map(projection.line))
      const fade = drawn.features.length > 0
      // While navigating, the route only moves from ahead to done: the trees along it are the same.
      const paths = [...done, ...ahead.map((piece) => piece.path)]
      const ends = paths.flatMap((path) => [path[0], path.at(-1)]).filter((spot) => spot !== undefined)
      const mark = ends.length === 0 ? '' : JSON.stringify([ends[0], ends.at(-1)])
      void loaded.then(() => {
        map.getSource<GeoJSONSource>('route')!.setData(drawn)
        if (mark !== routeMark) {
          routeMark = mark
          routePaths = paths
          drawing?.clear(paths)
        }
        if (fade === faded) return
        faded = fade
        drawing?.fade(fade)
        for (const layer of style.layers) for (const [property, value] of fadeOf(layer, fade)) map.setPaintProperty(layer.id, property, value)
      })
    },
    pose(next, over = 0) {
      const tilting = next.tilted && heights !== undefined
      if (tilting === tilted && next.low === low) return
      if (tilting !== tilted || next.low !== low) pitch = !tilting ? 0 : next.low ? TILT_ON_THE_WAY : TILT
      if (tilting !== tilted) {
        tilted = tilting
        if (tilted) map.touchPitch.enable()
        else map.touchPitch.disable()
        if (tilted && !mountains) shape?.().then((all) => (mountains = all), () => {})
        void loaded.then(() => {
          map.setTerrain(tilted ? { source: heights! } : null)
          clearGround()
        })
      }
      low = next.low
      moves++
      const target = { pitch, padding: space() }
      if (over) map.easeTo({ ...target, duration: over, easing: steady })
      else map.jumpTo(target)
    },
    frame(paths, { top, bottom }, over = 0) {
      const points = paths.flatMap((path) => projection.line(path)).map(position)
      if (points.length === 0) return
      if (tilted) {
        // Clear of the buttons down the right.
        const room = { top: top + 24, bottom: bottom + 24, left: 40, right: SIDE }
        // From the side that shows it best, as a piste map is drawn: up the slope at its face, with no
        // mountain in front, large on screen; leaning back less if that still helps.
        const fit = frameBest(spotsOf(points), tiltedView(Math.min(pitch, USUAL.lean - (USUAL.lean - CLOSE.lean) * smallness(points)), map.getBearing()), room, closest(points), groundOnce())
        if (!fit) return
        map.easeTo({ center: [fit.centre.lon, fit.centre.lat], zoom: fit.zoom, bearing: fit.bearing, pitch: fit.pitch, padding: space(), duration: over })
        moves++
        settleLeaning(points, room, fit.pitch, fit.bearing)
        return
      }
      const [lons, lats] = [points.map(([lon]) => lon), points.map(([, lat]) => lat)]
      const camera = map.cameraForBounds([Math.min(...lons), Math.min(...lats), Math.max(...lons), Math.max(...lats)], {
        padding: { top: top + 24, bottom: bottom + 24, left: 40, right: SIDE },
        maxZoom: closest(points),
        bearing: upright,
      })
      if (!camera) return
      const centre: [number, number] = [(Math.min(...lons) + Math.max(...lons)) / 2, (Math.min(...lats) + Math.max(...lats)) / 2]
      // The camera's own centre allows for the controls as if the map were flat. An offset is also right when it leans back.
      const offset: [number, number] = [0, (top - bottom) / 2 - space().top / 2]
      map.easeTo({ center: centre, zoom: camera.zoom ?? map.getZoom(), bearing: upright, pitch, padding: space(), offset, duration: over })
      moves++
    },
    chase(at, { top, bottom }, over) {
      const { x, y } = map.project(position(projection.pin(at)))
      const [left, right, highest, lowest] = [EDGE, container.clientWidth - EDGE - SIDE / 2, top + EDGE, container.clientHeight - bottom - EDGE]
      if (x > left && x < right && y > highest && y < lowest) return
      map.panBy([x - (left + right) / 2, y - (highest + lowest) / 2], { duration: over })
    },
    reveal(at, { top, bottom }, over = 0) {
      const { y } = map.project(position(projection.pin(at)))
      const [highest, lowest] = [top + 60, container.clientHeight - bottom - 30]
      const move = y > lowest ? y - lowest : y < highest ? y - highest : 0
      if (move) map.panBy([0, move], { duration: over })
    },
    showDestination(at) {
      if (!at) return void end.remove()
      end.setLngLat(position(projection.pin(at))).addTo(map)
    },
    glow(path) {
      void loaded.then(() => {
        const source = map.getSource<GeoJSONSource>('route-glow')
        if (!source || !map.getLayer('route-glow')) return
        cancelAnimationFrame(glowing)
        source.setData(feature({ type: 'LineString', coordinates: projection.line(path).map(position) }))
        const began = performance.now()
        const frame = (now: number) => {
          const done = Math.min(1, (now - began) / GLOW_TIME)
          // Quick off the mark, easing into the finish, and on past it for the tail to leave.
          const eased = 1 - (1 - done) ** 2
          map.setPaintProperty('route-glow', 'line-gradient', glowAt(eased * (1 + GLOW_PAST)))
          if (done < 1) glowing = requestAnimationFrame(frame)
          else source.setData({ type: 'FeatureCollection', features: [] })
        }
        glowing = requestAnimationFrame(frame)
      })
    },
    showPin(at) {
      if (at) pin.setLngLat(position(projection.pin(at)))
      if (at && !pinned) pin.addTo(map)
      if (!at) pin.remove()
      pinned = at !== null
    },
    showFriends(friends) {
      const keep = new Set(friends.map(({ id }) => id))
      for (const [id, marker] of friendMarkers) if (!keep.has(id)) (marker.remove(), friendMarkers.delete(id), gliding.delete(id))
      for (const { id, name, at, old, glide = 0 } of friends) {
        let marker = friendMarkers.get(id)
        if (!marker) {
          const element = document.createElement('button')
          element.type = 'button'
          element.className = 'friend'
          element.dataset['friend'] = id
          element.append(document.createElement('span'), document.createElement('b'))
          marker = new Marker({ element, anchor: 'left', offset: [-14, 0], subpixelPositioning: true }).setLngLat(position(projection.pin(at))).addTo(map)
          friendMarkers.set(id, marker)
        }
        const element = marker.getElement()
        element.firstElementChild!.textContent = [...name][0]!.toUpperCase()
        element.lastElementChild!.textContent = name
        element.classList.toggle('old', old)
        marker.setOpacity(old ? '0.6' : '1', COVERED)
        element.setAttribute('aria-label', t('{name}: show the way there', { name }))
        moveFriend(id, marker, position(projection.pin(at)), glide)
      }
    },
    onPoint: (listener) => void (point = listener),
    onTap: (listener) => void (tap = listener),
    showSpot(at) {
      const [drawn] = at ? projection.line([at]) : []
      if (drawn) spot.setLngLat(position(drawn))
      if (drawn && !spotted) spot.addTo(map)
      if (!drawn) spot.remove()
      spotted = drawn !== undefined
    },
    middle() {
      const { lat, lng } = map.getCenter()
      return pointedAt({ lat, lon: lng })
    },
    showDrawing(next) {
      drawing = next
      placeDrawing()
    },
    onFrame(listener) {
      let last = 0
      map.on('render', () => {
        const now = performance.now()
        if (last && map.isMoving() && map.loaded()) listener(now - last)
        last = map.isMoving() ? now : 0
      })
    },
    showNames(on) {
      const changed = named !== on
      named = on
      if (changed && drawing) placeDrawing()
      for (const layer of style.layers) if (layer.type === 'symbol' && !hidden.has(layer.id)) showLayer(layer.id, on)
    },
    onMove(listener) {
      // Only gestures carry an original event; moves made by the app do not.
      map.on('move', (event) => listener(Boolean(event.originalEvent)))
    },
    resize() {
      map.resize()
      if (low) map.setPadding(space())
    },
  }
}
