import { fingerprint, type Fingerprint } from '../core/fingerprint.ts'

// Small enough to be quick, large enough to average over plenty of pixels.
const [WIDTH, HEIGHT] = [800, 620]

/** How a picture looks, whatever its size or file type. */
export async function look(image: Blob): Promise<Fingerprint> {
  const picture = await createImageBitmap(image)
  const canvas = document.createElement('canvas')
  canvas.width = WIDTH
  canvas.height = HEIGHT
  const context = canvas.getContext('2d', { willReadFrequently: true })!
  context.imageSmoothingQuality = 'high'
  context.drawImage(picture, 0, 0, WIDTH, HEIGHT)
  picture.close()
  return fingerprint(context.getImageData(0, 0, WIDTH, HEIGHT).data, WIDTH, HEIGHT)
}
