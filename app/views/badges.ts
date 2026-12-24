import type { LiftStyle } from '../../core/resort.ts'
import { LIFT_COLOUR } from './layers.ts'

/** The round pictures on the map, as Apple Maps marks its stations and places: white on a colour, with a thin white edge. */
export type Badge = LiftStyle['type'] | 'restaurant' | 'toilets'
export const TOILETS = '#0f766e'
export const FOOD = '#c2410c'
const PREFIX = 'badge-'
export const badgeName = (badge: Badge) => PREFIX + badge
/** Drawn this many times larger than it shows, to stay sharp on any phone. */
export const BADGE_SCALE = 4

const SIZE = 96
type Pen = CanvasRenderingContext2D
const line = (pen: Pen, ...points: [x: number, y: number][]) => {
  pen.beginPath()
  points.forEach(([x, y], i) => (i ? pen.lineTo(x, y) : pen.moveTo(x, y)))
  pen.stroke()
}
const box = (pen: Pen, x: number, y: number, wide: number, tall: number, round: number) => {
  pen.beginPath()
  pen.roundRect(x, y, wide, tall, round)
  pen.fill()
}
/** A cabin on its cable, with windows cut out of it. */
const cabin = (pen: Pen, wide: number, windows: number) => {
  line(pen, [23, 34], [73, 26])
  line(pen, [48, 30], [48, 42])
  box(pen, 48 - wide / 2, 42, wide, 28, 7)
  pen.globalCompositeOperation = 'destination-out'
  const each = (wide - 5 * (windows + 1)) / windows
  for (let i = 0; i < windows; i++) box(pen, 48 - wide / 2 + 5 + i * (each + 5), 47, each, 10, 2)
  pen.globalCompositeOperation = 'source-over'
}

const DRAWINGS: Record<Badge, (pen: Pen) => void> = {
  cabin: (pen) => cabin(pen, 34, 2),
  tram: (pen) => cabin(pen, 48, 3),
  // From the front: a bench for several on one hanger, and the bar for their skis.
  chair: (pen) => {
    line(pen, [23, 32], [73, 24])
    line(pen, [48, 28], [48, 42])
    box(pen, 27, 41, 42, 17, 6)
    line(pen, [33, 58], [33, 70], [63, 70], [63, 58])
  },
  // A bar on a rope, slanting up the slope, over the snow it pulls along.
  drag: (pen) => {
    line(pen, [25, 32], [71, 24])
    line(pen, [58, 27], [40, 55])
    line(pen, [32, 50], [48, 60])
    line(pen, [26, 73], [70, 65])
  },
  // A belt up a gentle slope, with rollers.
  carpet: (pen) => {
    line(pen, [25, 63], [71, 47])
    line(pen, [25, 63], [29, 72], [75, 56], [71, 47])
    line(pen, [46, 43], [60, 38], [54, 31])
  },
  train: (pen) => {
    box(pen, 31, 25, 34, 38, 8)
    line(pen, [38, 66], [33, 73])
    line(pen, [58, 66], [63, 73])
    pen.globalCompositeOperation = 'destination-out'
    box(pen, 37, 32, 22, 13, 2)
    box(pen, 37, 52, 6, 5, 2)
    box(pen, 53, 52, 6, 5, 2)
    pen.globalCompositeOperation = 'source-over'
  },
  // A fork and a knife.
  restaurant: (pen) => {
    line(pen, [31, 26], [31, 39])
    line(pen, [38, 26], [38, 72])
    line(pen, [45, 26], [45, 39])
    line(pen, [31, 39], [34, 44], [42, 44], [45, 39])
    line(pen, [61, 72], [61, 26], [55, 34], [55, 51], [61, 51])
  },
  toilets: (pen) => {
    pen.font = '700 34px system-ui, sans-serif'
    pen.textAlign = 'center'
    pen.textBaseline = 'middle'
    pen.fillText('WC', 48, 50)
  },
}
const colourOf = (badge: Badge) => (badge === 'restaurant' ? FOOD : badge === 'toilets' ? TOILETS : LIFT_COLOUR)

/** Draws the badge the map asks for by name, or null if it isn't one. Here rather than downloaded, so that it works offline. */
export function drawBadge(name: string): ImageData | null {
  const badge = name.slice(PREFIX.length) as Badge
  if (!name.startsWith(PREFIX) || !(badge in DRAWINGS)) return null
  const canvas = () => Object.assign(document.createElement('canvas'), { width: SIZE, height: SIZE }).getContext('2d')!
  // By itself first, so that what is cut out of it shows the colour behind.
  const sign = canvas()
  Object.assign(sign, { fillStyle: '#fff', strokeStyle: '#fff', lineWidth: 5.5, lineCap: 'round', lineJoin: 'round' })
  DRAWINGS[badge](sign)
  const whole = canvas()
  for (const [reach, colour] of [[SIZE / 2 - 1, '#fff'], [SIZE / 2 - 7, colourOf(badge)]] as const) {
    whole.fillStyle = colour
    whole.beginPath()
    whole.arc(SIZE / 2, SIZE / 2, reach, 0, 2 * Math.PI)
    whole.fill()
  }
  whole.drawImage(sign.canvas, 0, 0)
  return whole.getImageData(0, 0, SIZE, SIZE)
}
