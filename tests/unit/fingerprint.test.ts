import { expect, it } from 'vitest'
import { difference, fingerprint, samePicture } from '../../core/fingerprint'

/** A smooth pattern, drawn at any size and optionally moved sideways or brightened. */
function picture(width: number, height: number, { shift = 0, brighter = 0 } = {}) {
  const rgba = new Uint8Array(width * height * 4)
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const value = 128 + 60 * Math.sin((x / width + shift) * 25) + 50 * Math.cos((y / height) * 18) + brighter
      rgba.fill(value, (y * width + x) * 4, (y * width + x) * 4 + 3)
    }
  }
  return fingerprint(rgba, width, height)
}

it('recognises the same picture at another size or slightly altered', () => {
  expect(samePicture(picture(1600, 1239), picture(800, 619))).toBe(true)
  expect(samePicture(picture(1600, 1239), picture(1600, 1239, { brighter: 1 }))).toBe(true)
})

it('notices a picture that has moved', () => {
  expect(samePicture(picture(1600, 1239), picture(1600, 1239, { shift: 0.01 }))).toBe(false)
})

it('never matches an empty or odd-sized fingerprint', () => {
  expect(samePicture('', '')).toBe(false)
  expect(difference('00', '0000')).toBe(255)
})
