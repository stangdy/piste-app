import { expect, it } from 'vitest'
import { joinPieces, type Piece } from '../../pipeline/join'

const piece = (main: boolean, ...points: [number, number][]): Piece => ({ main, points: points.map(([lon, lat]) => [lon, lat, 1000]) })

it('joins pieces of one road end to end, whichever way each was drawn', () => {
  const joined = joinPieces([piece(true, [0, 0], [1, 0]), piece(true, [2, 0], [1, 0]), piece(true, [2, 0], [3, 0])])
  expect(joined).toHaveLength(1)
  expect(joined[0]!.points.map(([lon]) => lon)).toEqual([0, 1, 2, 3])
})

it('stops at junctions, and where a main road meets a small one', () => {
  // A crossroads at [1, 0], and a small road carrying on from [3, 0].
  const joined = joinPieces([
    piece(true, [0, 0], [1, 0]),
    piece(true, [1, 0], [2, 0]),
    piece(true, [1, 0], [1, 1]),
    piece(true, [2, 0], [3, 0]),
    piece(false, [3, 0], [4, 0]),
  ])
  expect(joined.map(({ points }) => points.map(([lon, lat]) => `${lon},${lat}`).join(' ')).sort()).toEqual(['0,0 1,0', '1,0 1,1', '1,0 2,0 3,0', '3,0 4,0'])
})
