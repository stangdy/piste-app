import { expect, it } from 'vitest'
import { bearing, distance } from '../../core/geo'
import { glyphFor, layOut, pieceWidth, placeSign, STROKE, type SignConfig, type SignLook } from '../../core/signs'

const look: SignLook = { pieces: [{ text: 'AB', tall: 2 }], look: 'wood', thick: 0.3 }

it('stands a mapped sign between its two ends, reading from left to right', () => {
  const left = { lat: 45.5, lon: 6.9 }
  const right = { lat: 45.5, lon: 6.9002 }
  const sign = placeSign({ ...look, place: { osm: 'way/1', left, right } }, () => null)!
  expect(sign.at.lat).toBeCloseTo(45.5, 6)
  expect(sign.at.lon).toBeCloseTo(6.9001, 6)
  expect(sign.reads).toBeCloseTo(90, 1)
  expect(sign.wide).toBeCloseTo(distance(left, right), 6)
})

it('stands a sign by a lift with its back to the view, so the view is behind it in photos', () => {
  const top = { lat: 45.5, lon: 6.9 }
  const view = { lat: 45.4, lon: 6.9 }
  const config: SignConfig = { ...look, place: { lift: 'Top lift', end: 'top', metres: 30, bearing: 180, behind: view } }
  const sign = placeSign(config, (name, end) => (name === 'Top lift' && end === 'top' ? top : null))!
  expect(distance(top, sign.at)).toBeCloseTo(30, 0)
  expect(bearing(top, sign.at)).toBeCloseTo(180, 0)
  // Looking south at it, the words run west to east.
  expect(sign.reads).toBeCloseTo(270, 0)
  expect(sign.wide).toBeUndefined()
  expect(placeSign({ ...config, place: { ...config.place, lift: 'No such lift' } } as SignConfig, () => null)).toBeNull()
})

it('has every letter the signs use, each fitting in its own space', () => {
  for (const letter of '#TIGNESFOYSte') {
    const glyph = glyphFor(letter)!
    expect(glyph, letter).not.toBeNull()
    for (const [x, z] of glyph.strokes.flat()) {
      expect(x, letter).toBeGreaterThanOrEqual(STROKE / 2 - 0.1)
      expect(x, letter).toBeLessThanOrEqual(glyph.advance - STROKE / 2 + 0.1)
      expect(z, letter).toBeGreaterThanOrEqual(STROKE / 2 - 0.01)
      expect(z, letter).toBeLessThanOrEqual(1 - STROKE / 2 + 0.01)
    }
  }
  expect(glyphFor('?')).toBeNull()
})

it('lays the pieces out in order, and fits them to a known length', () => {
  const pieces = [{ text: '#', tall: 2 }, { text: 'Ste', tall: 2, plank: true, wide: 0.5 }, { text: 'FOY', tall: 3 }]
  const natural = layOut({ pieces })
  expect(natural.stretch).toBe(1)
  expect(natural.starts[0]).toBe(0)
  expect(natural.starts[1]).toBeGreaterThan(pieceWidth(pieces[0]!))
  expect(natural.starts[2]).toBeGreaterThan(natural.starts[1]! + 0.5)
  expect(natural.length).toBeCloseTo(natural.starts[2]! + pieceWidth(pieces[2]!), 6)
  expect(pieceWidth({ text: 'FOY', tall: 3 })).toBeCloseTo(3 * pieceWidth({ text: 'FOY', tall: 1 }), 6)

  const fitted = layOut({ pieces, wide: natural.length * 2 })
  expect(fitted.stretch).toBeCloseTo(2, 6)
  expect(fitted.length).toBeCloseTo(natural.length * 2, 6)
})
