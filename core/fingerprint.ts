/** Brightness of each cell in a coarse grid over a picture, as two hex digits per cell. */
export type Fingerprint = string

const COLUMNS = 32
const ROWS = 24

/**
 * The most two copies of one picture may differ by. Copies the resort's server has
 * resized or re-compressed differ by under 0.7; a drawing shifted by 0.5% differs by 7.
 */
const SAME = 2.5

/** Takes pixels as red, green, blue, alpha. */
export function fingerprint(rgba: ArrayLike<number>, width: number, height: number): Fingerprint {
  const sums = new Float64Array(COLUMNS * ROWS)
  const counts = new Float64Array(COLUMNS * ROWS)
  for (let y = 0; y < height; y++) {
    const row = Math.floor((y * ROWS) / height) * COLUMNS
    for (let x = 0; x < width; x++) {
      const cell = row + Math.floor((x * COLUMNS) / width)
      const i = (y * width + x) * 4
      sums[cell]! += 0.299 * rgba[i]! + 0.587 * rgba[i + 1]! + 0.114 * rgba[i + 2]!
      counts[cell]!++
    }
  }
  return [...sums].map((sum, i) => Math.round(sum / counts[i]!).toString(16).padStart(2, '0')).join('')
}

/** Typical difference in brightness, 0 to 255. */
export function difference(a: Fingerprint, b: Fingerprint): number {
  if (a.length !== b.length || a.length === 0) return 255
  let total = 0
  for (let i = 0; i < a.length; i += 2) {
    total += (parseInt(a.slice(i, i + 2), 16) - parseInt(b.slice(i, i + 2), 16)) ** 2
  }
  return Math.sqrt(total / (a.length / 2))
}

export const samePicture = (a: Fingerprint, b: Fingerprint): boolean => difference(a, b) <= SAME
