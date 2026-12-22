import { describe, expect, it } from 'vitest'
import { coveredBy, tileFileName, tilesCovering, tileUrl } from '../../core/tiles'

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

it('knows the box that tiles cover, touching no others', () => {
  const tiles = tilesCovering([45.54, 6.85, 45.62, 6.98], 11, 11)
  expect(tilesCovering(coveredBy(tiles), 11, 11)).toEqual(tiles)
  const [south, west, north, east] = coveredBy(tiles)
  expect(south).toBeLessThanOrEqual(45.54)
  expect(west).toBeLessThanOrEqual(6.85)
  expect(north).toBeGreaterThanOrEqual(45.62)
  expect(east).toBeGreaterThanOrEqual(6.98)
})

describe('tileFileName', () => {
  it('is the same for the same address, and short', () => {
    const url = 'https://tiles.example/wmts?LAYER=x&TILEMATRIX=15&TILEROW=11688&TILECOL=17004'
    expect(tileFileName(url)).toBe(tileFileName(url))
    expect(tileFileName(url)).toMatch(/^[0-9a-f]{16}\.tile$/)
  })

  it('differs across thousands of neighbouring tiles', () => {
    const names = new Set<string>()
    for (let x = 0; x < 80; x++) for (let y = 0; y < 80; y++) names.add(tileFileName(`https://tiles.example/17/${66000 + x}/${46000 + y}.pbf`))
    expect(names.size).toBe(6400)
  })
})
