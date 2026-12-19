import { expect, it } from 'vitest'
import { tilesCovering, tileUrl } from '../../core/tiles'

it('finds the tile holding a point', () => {
  // Greenwich, from the OpenStreetMap wiki's tile formula: x = 2^z / 2 on the meridian.
  expect(tilesCovering([51.4779, 0.0001, 51.4779, 0.0001], 10, 10)).toEqual([{ z: 10, x: 512, y: 340 }])
})

it('covers the whole box at every level', () => {
  const tiles = tilesCovering([-60, -100, 60, 100], 0, 2)
  expect(tiles.filter((t) => t.z === 0)).toHaveLength(1)
  expect(tiles.filter((t) => t.z === 1)).toHaveLength(4)
  // Columns 0 to 3; rows 1 and 2, as the outer rows start beyond 66 degrees.
  expect(tiles.filter((t) => t.z === 2)).toHaveLength(8)
})

it('fills in an address', () => {
  expect(tileUrl('https://t.test/{z}?r={y}&c={x}', { z: 3, x: 4, y: 5 })).toBe('https://t.test/3?r=5&c=4')
})
