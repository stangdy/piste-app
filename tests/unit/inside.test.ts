import { describe, expect, it } from 'vitest'
import { boxWith, groundCorners, keepInside, sameCamera, viewInside } from '../../core/inside'
import type { Box } from '../../core/resort'

const box: Box = [45, 6, 46, 7]

it('leaves points already inside alone', () => {
  expect(keepInside([{ lat: 45.2, lon: 6.2 }, { lat: 45.8, lon: 6.8 }], box)).toEqual({ lat: 0, lon: 0, tooWide: false })
})

it('moves points that stray over one edge back by as much as the furthest went', () => {
  const move = keepInside([{ lat: 46.1, lon: 6.5 }, { lat: 46.3, lon: 6.6 }, { lat: 45.5, lon: 7.05 }], box)
  expect(move.lat).toBeCloseTo(-0.3)
  expect(move.lon).toBeCloseTo(-0.05)
  expect(move.tooWide).toBe(false)
})

it('says when points spread wider or taller than the box, so only closing in will do', () => {
  expect(keepInside([{ lat: 45.5, lon: 5.9 }, { lat: 45.5, lon: 7.1 }], box).tooWide).toBe(true)
  expect(keepInside([{ lat: 44.9, lon: 6.5 }, { lat: 46.1, lon: 6.5 }], box).tooWide).toBe(true)
})

describe('a view on a map', () => {
  // Sainte Foy's drawn area, about 5 km across, on a phone.
  const area: Box = [45.56, 6.878, 45.605, 6.946]
  const view = { centre: { lat: 45.58, lon: 6.91 }, zoom: 14, bearing: 260, width: 390, height: 844 }
  const inside = (corners: { lat: number; lon: number }[]) =>
    corners.every(({ lat, lon }) => lat >= area[0] - 1e-5 && lat <= area[2] + 1e-5 && lon >= area[1] - 1e-5 && lon <= area[3] + 1e-5)

  it('is left alone where it stays on the map', () => {
    expect(viewInside(view, area, 18)).toEqual({ centre: view.centre, zoom: 14 })
  })

  it('stops at the edge when moved off it', () => {
    const off = { ...view, centre: { lat: 45.6, lon: 6.945 } }
    const kept = viewInside(off, area, 18)
    expect(inside(groundCorners({ ...off, ...kept }))).toBe(true)
  })

  it('closes in rather than show beyond the map when zoomed far out, turned or not', () => {
    for (const bearing of [0, 45, 260]) {
      const far = { ...view, zoom: 11, bearing }
      const kept = viewInside(far, area, 18)
      expect(kept.zoom).toBeGreaterThan(11)
      expect(inside(groundCorners({ ...far, ...kept }))).toBe(true)
    }
  })

  it('closes in by just enough, so that pinching at the limit never shakes', () => {
    const zooms = [11, 11.013, 11.4, 12].map((zoom) => viewInside({ ...view, zoom }, area, 18).zoom)
    for (const zoom of zooms) expect(zoom).toBeCloseTo(zooms[0]!, 6)
  })

  it('may stay past the edge where it already is, but go no further', () => {
    const past = { ...view, centre: { lat: 45.61, lon: 6.91 } }
    const further = { ...view, centre: { lat: 45.62, lon: 6.91 } }
    expect(viewInside(past, boxWith(area, past), 18).centre.lat).toBeCloseTo(45.61, 4)
    expect(viewInside(further, boxWith(area, past), 18).centre.lat).toBeCloseTo(45.61, 4)
    expect(boxWith(area, { ...view, zoom: 16 })).toEqual(area)
  })

  it('knows a view measured from other ground from one that has moved', () => {
    const lean = 60
    // 200 m further along the line of sight, on lower ground: further away by 200 m over the sine of the lean.
    const turn = (view.bearing * Math.PI) / 180
    const across = Math.cos((view.centre.lat * Math.PI) / 180)
    const slid = (metres: number) => ({ lat: view.centre.lat + (metres * Math.cos(turn)) / 111_320, lon: view.centre.lon + (metres * Math.sin(turn)) / (111_320 * across) })
    const away = (1.5 * 844 * 40_075_016.686 * across) / (512 * 2 ** view.zoom)
    const zoom = view.zoom - Math.log2((away + 200 / Math.sin((lean * Math.PI) / 180)) / away)
    expect(sameCamera(view, { centre: slid(200), zoom }, lean, 844)).toBe(true)
    expect(sameCamera(view, view, lean, 844)).toBe(true)
    // Dragged, however little, or pinched.
    for (const metres of [200, 1, -200]) expect(sameCamera(view, { centre: slid(metres), zoom: view.zoom }, lean, 844)).toBe(false)
    expect(sameCamera(view, { centre: view.centre, zoom: 13.9 }, lean, 844)).toBe(false)
  })
})
