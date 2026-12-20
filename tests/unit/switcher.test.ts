import { describe, expect, it } from 'vitest'
import type { Fix } from '../../core/types'
import type { Camera, MapView } from '../../app/views/map-view'
import { createSwitcher } from '../../app/views/switcher'

function fakeView(zoom: number) {
  let camera: Camera = { centre: { lat: 45.58, lon: 6.9 }, zoom }
  let moved = (_byUser: boolean) => {}
  const classes = new Set<string>()
  const container = {
    classList: { add: (c: string) => classes.add(c), remove: (c: string) => classes.delete(c) },
    setAttribute() {}, removeAttribute() {},
  } as unknown as HTMLElement
  const view: MapView = {
    container,
    camera: () => camera,
    look: (next) => void (camera = { centre: { lat: next.centre.lat, lon: next.centre.lon }, zoom: next.zoom }),
    showPosition() {}, showHeading() {}, showPath() {}, showNames() {}, showLayer() {}, resize() {},
    onMove: (listener) => void (moved = listener),
  }
  return { view, drag: (next: Camera) => { camera = next; moved(true) } }
}
const fix = (lat: number, lon: number): Fix => ({ lat, lon, accuracy: 10, altitude: null, course: null, speed: null, time: 0 })
const SKIER = fix(45.579, 6.91)

function setUp() {
  const [piste, real] = [fakeView(13), fakeView(13)]
  let userMoves = 0
  const views = createSwitcher(piste.view, real.view, [45.54, 6.85, 45.62, 6.98], () => userMoves++)
  return { piste, real, views, userMoves: () => userMoves }
}

describe('switcher', () => {
  it('hands the same camera over when swapping', () => {
    const { piste, real, views } = setUp()
    const camera = { centre: { lat: 45.575, lon: 6.92 }, zoom: 15.5 }
    piste.drag(camera)
    views.swap()
    expect(views.main).toBe(real.view)
    expect(real.view.camera()).toEqual(camera)
  })

  it('points the inset at the skier, or at the main view when they are far away', () => {
    const { piste, real, views } = setUp()
    views.showPosition(SKIER)
    expect(real.view.camera().centre).toEqual({ lat: SKIER.lat, lon: SKIER.lon })
    views.showPosition(fix(51.5, -0.12))
    expect(real.view.camera().centre).toEqual(piste.view.camera().centre)
  })

  it('stops following once the user moves the map, and says so once', () => {
    const { piste, views, userMoves } = setUp()
    views.showPosition(SKIER)
    views.follow(true)
    expect(piste.view.camera().centre).toEqual({ lat: SKIER.lat, lon: SKIER.lon })
    const moved = { centre: { lat: 45.57, lon: 6.9 }, zoom: 15 }
    piste.drag(moved)
    piste.drag(moved)
    expect(userMoves()).toBe(1)
    views.showPosition(fix(45.58, 6.92))
    expect(piste.view.camera()).toEqual(moved)
  })
})
