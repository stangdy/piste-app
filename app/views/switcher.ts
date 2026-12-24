import type { Difficulty } from '../../core/graph.ts'
import type { Piece } from '../../core/route.ts'
import type { Fix, LatLon } from '../../core/types.ts'
import type { FriendMark, MapView, Pointed, Shade } from './map-view.ts'

const FOLLOW_ZOOM = 15
/** How long moves take, in milliseconds. Turning is quick, as a new direction comes many times a second. */
const GLIDE = 500
/** Slower, to keep up with a friend on the move. Milliseconds. */
const CHASE = 1200
const TURN = 150
/** How quickly the map catches up with a gliding position: this share of the way a second, over and over. */
const CATCH_UP = 5

export interface Switcher {
  readonly main: MapView
  /** Swaps the two views, keeping the same area on screen. */
  swap(): void
  /** Puts another view in the place of one of the two, showing the same area. */
  replace(old: MapView, next: MapView): void
  showPosition(fix: Fix | null): void
  /** Moves the position smoothly. Call with every frame and the seconds since the last one, then settle. */
  glide(fix: Fix, seconds: number): void
  settle(): void
  /** Which way the user faces, in degrees from north, or null if unknown. */
  showHeading(degrees: number | null): void
  /** Highlights a run or a lift on every view. An empty list clears it. */
  showPath(paths: LatLon[][]): void
  /** Shows a route on every view, with the part already covered in grey, and fades everything else. No lists clear it. */
  showRoute(ahead?: Piece[], done?: LatLon[][]): void
  /** Keeps the position centred until the user moves the map. */
  follow(on: boolean): void
  /** 'upright' is each map's normal way up, 'facing' turns with the user, and 'turned' is how they left it. */
  readonly turned: 'upright' | 'facing' | 'turned'
  /** Keeps the way the user faces at the top, until they move the map. */
  face(): void
  /** The map's normal way up. If they had turned it themselves, how it was is kept, for `turnBack`. */
  straighten(): void
  /** Whether there is a way they had turned the map to go back to: straightened since, and not moved. */
  readonly canTurnBack: boolean
  turnBack(): void
  /** A direction to use when nobody knows which way the user faces. */
  expect(degrees: number | null): void
  /** Leans the map back to show the mountain's shape, on maps that can. */
  tilt(on: boolean): void
  /** Puts the user low on the screen, leaving more room for the way ahead. */
  lower(on: boolean): void
  /** Stops following, and fits these lines on screen. */
  frame(paths: LatLon[][], space: { top: number; bottom: number }): void
  /**
   * Remembers what is on screen. Call the result to go back there, unless the user has moved
   * the map since (or `anyway`). It says whether the map was following them, for that to start again.
   */
  remember(): (anyway?: boolean) => boolean
  /** Keeps a moving place in view. Nothing happens once the map has been moved by hand since `hand()` gave this number. */
  chase(at: LatLon, space: { top: number; bottom: number }, since: number): void
  hand(): number
  /** Moves the map just enough to bring a place out from under the controls. */
  reveal(at: LatLon, space: { top: number; bottom: number }): void
  /** Shows a pin on every view, or takes it away. */
  showPin(at: LatLon | null): void
  /** Marks where a route ends on every view, or takes the mark away. */
  showDestination(at: LatLon | null): void
  /** Runs a glow once along a route on the big view, to show which way it goes. */
  glow(path: LatLon[]): void
  /** Shows friends on every view. */
  showFriends(friends: FriendMark[]): void
  /** Calls back when someone presses and holds the map, or drags the pin. */
  onPoint(listener: (place: Pointed) => void): void
  /** Calls back when someone taps the map once. */
  onTap(listener: (place: Pointed) => void): void
  /** Marks a spot on a run on every view, or takes the mark away. */
  showSpot(at: LatLon | null): void
  /** Shows where the shade lies, on the big view only. Null takes it away. */
  showShade(shade: Shade | null): void
  showReach(hardest: Difficulty, beyond: ReadonlySet<number>): void
  /** Calls back whenever the map on screen turns, with where north is on it. */
  onTurn(listener: (north: number) => void): void
}

/** Runs two views: one on screen, the other waiting out of sight for a switch. */
export function createSwitcher(main: MapView, inset: MapView, onUserMove: () => void): Switcher {
  let latest: Fix | null = null
  let shade: Shade | null = null
  let following = false
  let facing = false
  /** Every frame moves the map, so nothing else should. */
  let gliding = false
  /** How often the user has moved the map. */
  let byHand = 0
  /** Where the map is turned, or turning, to. */
  let bearing: number | null = null
  /** How they had turned the map before it was straightened, until they move it again. */
  let left: number | null = null
  let tell = (_north: number) => {}
  let heading: number | null = null
  let expected: number | null = null
  let paths: LatLon[][] = []
  let route: [ahead: Piece[], done: LatLon[][]] = [[], []]
  let pin: LatLon | null = null
  let destination: LatLon | null = null
  let friends: FriendMark[] = []
  let point = (_place: Pointed) => {}
  let tap = (_place: Pointed) => {}
  let spot: LatLon | null = null
  let tilted = false
  let low = false
  const pose = (over = 0) => main.pose({ tilted, low }, over)

  // The other view waits out of sight: it is placed only when it comes on screen, so moving the map costs no more.
  const aimInset = () => tell(main.north())

  const arrange = () => {
    main.container.classList.remove('inset')
    inset.container.classList.add('inset')
    main.container.removeAttribute('aria-hidden')
    inset.container.setAttribute('aria-hidden', 'true')
    main.resize()
    inset.resize()
    // The small inset stays flat: the mountain's shape would only slow it down.
    inset.pose({ tilted: false, low: false })
    pose()
    main.showNames(true)
    inset.showNames(false)
  }

  const centre = (over: number) => {
    if (latest && !gliding) main.look({ centre: latest, zoom: Math.max(main.camera().zoom, FOLLOW_ZOOM), bearing }, over)
  }
  const turnTo = (next: number | null, over: number) => {
    bearing = next
    if (following && latest) centre(over)
    else main.turn(bearing, over)
  }

  const known = new Set<MapView>()
  const watch = (view: MapView) => {
    if (known.has(view)) return
    known.add(view)
    view.onPoint((place) => {
      if (view === main) point(place)
    })
    view.onTap((place) => {
      if (view === main) tap(place)
    })
    view.onMove((byUser) => {
      if (view !== main) return
      if (byUser) {
        byHand++
        left = null
        bearing = main.camera().bearing
        if (following || facing) {
          following = facing = false
          onUserMove()
        }
      }
      if (gliding) tell(main.north())
      else aimInset()
    })
  }

  watch(main)
  watch(inset)
  arrange()
  aimInset()

  return {
    get main() {
      return main
    },
    swap() {
      const camera = main.camera()
      ;[main, inset] = [inset, main]
      inset.showShade(null)
      main.showShade(shade)
      arrange()
      main.look({ ...camera, bearing })
      // Finishes the job if the swap came while the old view was still gliding to the skier.
      if (following) centre(0)
      aimInset()
    },
    replace(old, next) {
      const camera = main.camera()
      if (main === old) main = next
      else inset = next
      watch(next)
      old.container.hidden = true
      next.container.hidden = false
      next.showPosition(latest)
      next.showHeading(heading)
      next.showPath(paths)
      next.showRoute(...route)
      next.showPin(pin)
      next.showDestination(destination)
      old.showDestination(null)
      next.showFriends(friends)
      old.showFriends([])
      next.showSpot(spot)
      old.showShade(null)
      main.showShade(shade)
      arrange()
      main.look({ ...camera, bearing })
      if (following) centre(0)
      aimInset()
    },
    showPosition(fix) {
      latest = fix
      main.showPosition(fix)
      inset.showPosition(fix)
      if (following) centre(GLIDE)
      aimInset()
    },
    glide(fix, seconds) {
      gliding = true
      latest = fix
      heading = fix.course
      main.moveDot(fix)
      if (facing) bearing = fix.course
      if (!following) return
      main.approach({ centre: fix, zoom: Math.max(main.camera().zoom, FOLLOW_ZOOM), bearing }, 1 - Math.exp(-seconds * CATCH_UP))
    },
    settle() {
      gliding = false
    },
    showHeading(degrees) {
      heading = degrees
      main.showHeading(degrees)
      inset.showHeading(degrees)
      if (facing && degrees !== null) turnTo(degrees, TURN)
    },
    showReach(hardest, beyond) {
      main.showReach(hardest, beyond)
      inset.showReach(hardest, beyond)
    },
    showShade(next) {
      shade = next
      main.showShade(shade)
    },
    showPath(next) {
      paths = next
      main.showPath(paths)
      inset.showPath(paths)
    },
    showRoute(ahead = [], done = []) {
      route = [ahead, done]
      main.showRoute(...route)
      inset.showRoute(...route)
    },
    follow(on) {
      following = on
      if (on) centre(GLIDE)
    },
    get turned() {
      return facing ? 'facing' : bearing === null ? 'upright' : 'turned'
    },
    face() {
      facing = true
      left = null
      const towards = heading ?? expected
      if (towards !== null) turnTo(towards, GLIDE)
    },
    straighten() {
      left = facing ? null : bearing
      facing = false
      turnTo(null, GLIDE)
    },
    get canTurnBack() {
      return left !== null
    },
    turnBack() {
      const back = left
      left = null
      if (back !== null) turnTo(back, GLIDE)
    },
    expect(degrees) {
      expected = degrees
      if (facing && heading === null && degrees !== null) turnTo(degrees, GLIDE)
    },
    tilt(on) {
      tilted = on
      pose(GLIDE)
      // Leaning takes over from any move still going on, such as the one to the user.
      if (following) centre(GLIDE)
    },
    lower(on) {
      low = on
      pose()
    },
    frame(lines, space) {
      following = facing = false
      bearing = left = null
      onUserMove()
      main.frame(lines, space, GLIDE)
    },
    remember() {
      const [before, camera, followed, faced] = [byHand, main.camera(), following, facing]
      return (anyway = false) => {
        if (byHand !== before && !anyway) return false
        bearing = camera.bearing
        left = null
        facing = faced
        main.look(camera, GLIDE)
        return followed
      }
    },
    chase(at, space, since) {
      if (byHand === since) main.chase(at, space, CHASE)
    },
    hand: () => byHand,
    reveal: (at, space) => main.reveal(at, space, GLIDE),
    showDestination(at) {
      destination = at
      main.showDestination(at)
      inset.showDestination(at)
    },
    glow(path) {
      main.glow(path)
    },
    showPin(at) {
      pin = at
      main.showPin(at)
      inset.showPin(at)
    },
    showFriends(next) {
      friends = next
      main.showFriends(next)
      inset.showFriends(next)
    },
    onPoint: (listener) => void (point = listener),
    onTap: (listener) => void (tap = listener),
    showSpot(at) {
      spot = at
      main.showSpot(at)
      inset.showSpot(at)
    },
    onTurn(listener) {
      tell = listener
      tell(main.north())
    },
  }
}
