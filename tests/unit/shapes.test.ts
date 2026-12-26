import { expect, it } from 'vitest'
import { hangOn, type Spot } from '../../core/cable'
import { boughTree, CORNER, hanging, liftWorks, tree } from '../../app/views/shapes'

it('paints a moving carpet in the greys of the other lifts, never the red of their seats', () => {
  const line: Spot[] = [[0, 0, 1500, 0], [60, 20, 1510, 0]]
  const { shape } = liftWorks([{ line, style: { type: 'carpet', bubble: false, apart: 0 } }])
  const colours = new Uint8Array(shape)
  expect(colours.length).toBeGreaterThan(0)
  for (let at = 16; at < colours.length; at += CORNER) expect(colours[at]!).toBeLessThan(colours[at + 2]!)
})

it('carries people up a moving carpet on its belt, from the bottom to the top and never back down', () => {
  const line: Spot[] = [[0, 0, 1500, 0], [30, 0, 1506, 0], [60, 0, 1509, 0]]
  const style = { type: 'carpet', bubble: false, apart: 6 } as const
  const [belt] = liftWorks([{ line, style }]).cables[0]!
  const riders = (moved: number) => {
    const out: number[] = []
    hangOn(belt!, style, moved, out)
    return Array.from({ length: out.length / 6 }, (_, i) => out.slice(i * 6, i * 6 + 6))
  }
  const still = riders(0)
  expect(still).toHaveLength(10)
  for (const moved of [0, 2, 5, 400]) {
    for (const [east, south, ground, above, ...way] of riders(moved)) {
      expect([south, above, ...way]).toEqual([0, 0.8, 1, 0])
      // On the slope of the belt, wherever they are along it.
      expect(ground).toBeCloseTo(east! < 30 ? 1500 + east! / 5 : 1506 + (east! - 30) / 10)
    }
  }
  riders(2).forEach(([east], i) => expect(east).toBeGreaterThan(still[i]![0]!))
})

it('draws a carpet\'s riders with few triangles, and none of the red of seats', () => {
  const rider = new Uint8Array(hanging({ type: 'carpet', bubble: false, apart: 6 }))
  expect(rider.length / CORNER / 3).toBeLessThanOrEqual(50)
  for (let at = 16; at < rider.length; at += CORNER) expect(rider[at]!).toBeLessThanOrEqual(rider[at + 2]!)
})

it('gives a near tree the height and colours of a far one, so that it can take its place', () => {
  const look = (shape: ArrayBuffer) => {
    const corners = Array.from({ length: shape.byteLength / CORNER }, (_, i) => new DataView(shape, i * CORNER, CORNER))
    return {
      top: Math.max(...corners.map((corner) => corner.getFloat32(12, true))),
      wide: Math.max(...corners.map((corner) => Math.hypot(corner.getFloat32(0, true), corner.getFloat32(4, true)))),
      palest: Math.max(...corners.map((corner) => corner.getUint8(17))),
      triangles: corners.length / 3,
    }
  }
  const [far, near] = [look(tree()), look(boughTree())]
  expect(near.top).toBe(far.top)
  expect(Math.abs(near.wide - far.wide)).toBeLessThanOrEqual(0.051)
  expect(Math.abs(near.palest - far.palest)).toBeLessThan(30)
  expect(far.triangles).toBe(14)
  expect(near.triangles).toBeLessThanOrEqual(44)
})
