import { describe, expect, it } from 'vitest'
import type { Fix } from '../../core/types'
import type { Camera, MapView, Pose } from '../../app/views/map-view'
import { fadeOf, routeFeatures, stepBack } from '../../app/views/layers'
import { createSwitcher } from '../../app/views/switcher'

function fakeView(zoom: number) {
  let camera: Camera = { centre: { lat: 45.58, lon: 6.9 }, zoom, bearing: null }
  let pose: Pose = { tilted: false, low: false }
  let moved = (_byUser: boolean) => {}
  const classes = new Set<string>()
  const container = {
    classList: { add: (c: string) => classes.add(c), remove: (c: string) => classes.delete(c) },
    setAttribute() {}, removeAttribute() {},
  } as unknown as HTMLElement
  const chased: unknown[] = []
  const view: MapView = {
    container,
    camera: () => camera,
    // Like the real map, it reports moves made by the app as well as the user's.
    look: (next) => {
      camera = { centre: { lat: next.centre.lat, lon: next.centre.lon }, zoom: next.zoom, bearing: next.bearing }
      moved(false)
    },
    approach: (next) => {
      camera = next
      moved(false)
    },
    moveDot() {},
    turn: (bearing) => {
      camera = { ...camera, bearing }
      moved(false)
    },
    north: () => -(camera.bearing ?? 0),
    showPosition() {}, showHeading() {}, showPath() {}, showRoute() {}, showNames() {}, showLayers() {}, showDrawing() {}, onFrame() {}, resize() {},
    pose: (next) => void (pose = next), frame() {}, reveal() {}, chase: (at) => void chased.push(at), showPin() {}, showDestination() {}, glow() {}, onPoint() {}, onTap() {}, showSpot() {}, showShade() {}, showReach() {},
    showFriends() {},
    middle: () => ({ at: camera.centre, reach: 10 }),
    onMove: (listener) => void (moved = listener),
  }
  return { view, chased, pose: () => pose, drag: (next: Camera) => { camera = next; moved(true) } }
}
const fix = (lat: number, lon: number): Fix => ({ lat, lon, accuracy: 10, altitude: null, course: null, speed: null, time: 0 })
const SKIER = fix(45.579, 6.91)

function setUp() {
  const [piste, real] = [fakeView(13), fakeView(13)]
  let userMoves = 0
  const views = createSwitcher(piste.view, real.view, () => userMoves++)
  return { piste, real, views, userMoves: () => userMoves }
}

it('draws the covered part of a route under the way ahead, and fades the rest', () => {
  const [a, b, c] = [{ lat: 1, lon: 2 }, { lat: 3, lon: 4 }, { lat: 5, lon: 6 }]
  expect(routeFeatures([{ kind: 'run', name: 'A', difficulty: 'easy', path: [b, c] }], [[a, b]]).features).toMatchObject([
    { properties: { done: true }, geometry: { coordinates: [[2, 1], [4, 3]] } },
    { properties: { done: false, difficulty: 'easy' }, geometry: { coordinates: [[4, 3], [6, 5]] } },
  ])
  const [areas, route] = stepBack([
    { id: 'areas', type: 'fill', source: 'areas', paint: { 'fill-opacity': 0.5 } },
    { id: 'route', type: 'line', source: 'route' },
  ])
  expect(fadeOf(areas!, true)).toEqual([['fill-opacity', 0.2]])
  expect(fadeOf(areas!, false)).toEqual([['fill-opacity', 0.5]])
  expect(fadeOf(route!, true)).toEqual([])
})

describe('switcher', () => {
  it('hands the same camera over when swapping', () => {
    const { piste, real, views } = setUp()
    const camera = { centre: { lat: 45.575, lon: 6.92 }, zoom: 15.5, bearing: 40 }
    piste.drag(camera)
    views.swap()
    expect(views.main).toBe(real.view)
    expect(real.view.camera()).toEqual(camera)
  })

  it('keeps both maps turned the same way, whoever turned them', () => {
    const { piste, real, views } = setUp()
    piste.drag({ centre: { lat: 45.575, lon: 6.92 }, zoom: 14, bearing: 70 })
    expect(views.turned).toBe('turned')
    views.swap()
    expect(real.view.camera().bearing).toBe(70)
    views.straighten()
    expect(views.turned).toBe('upright')
    views.showPosition(SKIER)
    expect(real.view.camera().bearing).toBeNull()
    views.swap()
    expect(piste.view.camera().bearing).toBeNull()
  })

  it('turns with the user until they move the map', () => {
    const { piste, real, views, userMoves } = setUp()
    views.showPosition(SKIER)
    views.follow(true)
    views.face()
    views.showHeading(0)
    views.showHeading(120)
    expect(piste.view.camera().bearing).toBe(120)
    expect(piste.view.camera().centre).toEqual({ lat: SKIER.lat, lon: SKIER.lon })
    views.swap()
    expect(real.view.camera().bearing).toBe(120)
    real.drag({ ...real.view.camera(), bearing: 100 })
    views.showHeading(200)
    expect(views.turned).toBe('turned')
    expect(userMoves()).toBe(1)
    expect(real.view.camera().bearing).toBe(100)
  })

  it('tilts only the big map, and goes by the route when nobody knows the way they face', () => {
    const { piste, real, views } = setUp()
    views.tilt(true)
    expect([piste.pose().tilted, real.pose().tilted]).toEqual([true, false])
    views.swap()
    expect([piste.pose().tilted, real.pose().tilted]).toEqual([false, true])
    views.showPosition(SKIER)
    views.follow(true)
    views.face()
    views.expect(80)
    expect(real.view.camera().bearing).toBe(80)
    views.showHeading(200)
    views.expect(90)
    expect(real.view.camera().bearing).toBe(200)
  })

  it('leaves the map to every frame while gliding, until the user moves it', () => {
    const { piste, views } = setUp()
    const at = (lat: number, course: number): Fix => ({ ...fix(lat, 6.91), course })
    views.showPosition(at(45.579, 90))
    views.follow(true)
    views.face()
    views.glide(at(45.58, 80), 0.016)
    expect(piste.view.camera()).toMatchObject({ centre: { lat: 45.58 }, bearing: 80 })
    // The slower updates that come along must not pull the map about.
    views.showPosition(at(45.59, 70))
    views.showHeading(70)
    expect(piste.view.camera()).toMatchObject({ centre: { lat: 45.58 }, bearing: 80 })

    const elsewhere = { centre: { lat: 45.56, lon: 6.95 }, zoom: 16, bearing: 10 }
    piste.drag(elsewhere)
    views.glide(at(45.581, 80), 0.016)
    expect(piste.view.camera()).toEqual(elsewhere)

    views.settle()
    views.follow(true)
    expect(piste.view.camera().centre.lat).toBe(45.581)
  })

  it('goes back to what was on screen, unless the user has moved the map since', () => {
    const { piste, views } = setUp()
    const before = { centre: { lat: 45.575, lon: 6.92 }, zoom: 15.5, bearing: 40 }
    piste.drag(before)
    const goBack = views.remember()
    views.straighten()
    expect(piste.view.camera()).not.toEqual(before)
    expect(goBack()).toBe(false)
    expect(piste.view.camera()).toEqual(before)

    views.showPosition(SKIER)
    views.follow(true)
    const followed = views.remember()
    views.frame([], { top: 0, bottom: 0 })
    expect(followed()).toBe(true)

    const moved = views.remember()
    piste.drag({ ...before, zoom: 17 })
    expect(moved()).toBe(false)
    expect(piste.view.camera().zoom).toBe(17)
  })

  it('stops following once the user moves the map, and says so once', () => {
    const { piste, views, userMoves } = setUp()
    views.showPosition(SKIER)
    views.follow(true)
    expect(piste.view.camera().centre).toEqual({ lat: SKIER.lat, lon: SKIER.lon })
    const moved = { centre: { lat: 45.57, lon: 6.9 }, zoom: 15, bearing: null }
    piste.drag(moved)
    piste.drag(moved)
    expect(userMoves()).toBe(1)
    views.showPosition(fix(45.58, 6.92))
    expect(piste.view.camera()).toEqual(moved)
  })
})

it('keeps a friend in view until the map is moved by hand', () => {
  const { piste, views } = setUp()
  const since = views.hand()
  views.chase(SKIER, { top: 0, bottom: 0 }, since)
  expect(piste.chased).toHaveLength(1)
  piste.drag({ centre: { lat: 45.6, lon: 6.9 }, zoom: 14, bearing: null })
  views.chase(SKIER, { top: 0, bottom: 0 }, since)
  expect(piste.chased).toHaveLength(1)
})
