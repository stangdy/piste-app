// Works out where the shade lies, away from the page, so the slider and the map stay smooth meanwhile.
import { shadeOver, sunAt, type HeightGrid } from '../core/sun.ts'
import type { Box } from '../core/resort.ts'
import type { LatLon } from '../core/types.ts'

/** Sent once: the mountain, and the grid the shade is worked out on. */
export interface SunSetUp {
  grid: HeightGrid
  box: Box
  columns: number
  rows: number
  place: LatLon
}
/** Then one at a time: a time, and back comes its shade, one byte per cell, 1 for shade. */
export interface SunAnswer {
  time: number
  columns: number
  shade: Uint8Array
}

let setUp: SunSetUp | null = null
addEventListener('message', (event: MessageEvent<SunSetUp | { time: number }>) => {
  if ('grid' in event.data) {
    setUp = event.data
    return
  }
  if (!setUp) return
  const { grid, box, columns, rows, place } = setUp
  const { time } = event.data
  const shade = shadeOver(box, columns, rows, grid, sunAt(time, place))
  const answer: SunAnswer = { time, columns, shade }
  postMessage(answer, { transfer: [shade.buffer] })
})
