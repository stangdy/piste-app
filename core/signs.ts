import { bearing, destination, distance } from './geo.ts'
import type { LatLon } from './types.ts'

/**
 * Big letters spelling out a resort's name, for photos. Each part stands on its own:
 * letters, or an upright plank with a word written down it.
 */
export interface SignPiece {
  text: string
  /** Metres. */
  tall: number
  /** Paint, as #rrggbb. Wood is left bare. */
  colour?: string
  /** A plank, with the text written up it, bottom to top. */
  plank?: boolean
  /** Its width, if not the letters' own. Metres. */
  wide?: number
  /** A plank's lettering, as #rrggbb. */
  ink?: string
}

export interface SignLook {
  /** Read from left to right. */
  pieces: SignPiece[]
  look: 'wood' | 'painted'
  /** Front to back. Metres. */
  thick: number
  /** A plinth the letters stand on. Metres. */
  base?: { tall: number; deep: number }
  /** How thick the letters' strokes are, as a share of their height. */
  stroke?: number
  /** The space between pieces, as a share of their height. */
  gap?: number
}

/** Where a sign stands, as the resort's settings give it. */
export type SignPlace =
  /** Its two ends as read, left then right, from an OpenStreetMap outline. */
  | { osm: string; left: LatLon; right: LatLon }
  /**
   * This far from a lift's end, in that direction (degrees clockwise from north), with its back
   * to a place, so that the place is behind it in photos.
   */
  | { lift: string; end: 'top' | 'bottom'; metres: number; bearing: number; behind: LatLon }

export interface SignConfig extends SignLook {
  place: SignPlace
}

/** A sign, ready to draw. */
export interface Sign extends SignLook {
  /** The middle of its foot. */
  at: LatLon
  /** The way its words read, left to right: degrees clockwise from north. */
  reads: number
  /** Its whole length, where known: the letters are spread or squeezed to fit. Metres. */
  wide?: number
}

/** What a sign says, to find it by: its pieces in order, a word on a plank of its own set apart, as "#Ste FOY". */
export function signName({ pieces }: Pick<SignLook, 'pieces'>): string {
  return pieces.map(({ text, plank }) => (plank ? `${text} ` : text)).join('').trim()
}

/** Where a sign stands. `liftEnd` finds the end of a lift, or null if there is no such lift. */
export function placeSign({ place, ...look }: SignConfig, liftEnd: (lift: string, end: 'top' | 'bottom') => LatLon | null): Sign | null {
  if ('osm' in place) {
    const { left, right } = place
    const middle = { lat: (left.lat + right.lat) / 2, lon: (left.lon + right.lon) / 2 }
    return { ...look, at: middle, reads: bearing(left, right), wide: distance(left, right) }
  }
  const from = liftEnd(place.lift, place.end)
  if (!from) return null
  const at = destination(from, place.metres, place.bearing)
  // Someone taking the photo looks towards the place behind, so the words read to their right.
  return { ...look, at, reads: (bearing(at, place.behind) + 90) % 360 }
}

/** A letter is drawn with strokes of this width, its capitals one unit tall. */
export const STROKE = 0.26
const H = STROKE / 2
/** Between letters, in the same units. */
export const LETTER_GAP = 0.08
/** Between the pieces of a sign, as a share of their height. */
export const PIECE_GAP = 0.1

type Pt = [x: number, z: number]
export interface Glyph {
  /** Width, in units of the letter's height. */
  advance: number
  /** Lines along the middle of each stroke. Each segment is drawn as a bar with square ends. */
  strokes: Pt[][]
}

const arc = (cx: number, cz: number, r: number, from: number, to: number, steps = 14): Pt[] =>
  Array.from({ length: steps + 1 }, (_, i) => {
    const angle = from + ((to - from) * i) / steps
    return [cx + r * Math.cos(angle), cz + r * Math.sin(angle)]
  })
const UP = Math.PI / 2

/** Bold, narrow capitals, the kind resorts use, and the few small letters their signs need. */
const GLYPHS: Record<string, Glyph> = {
  '#': { advance: 0.7, strokes: [[[0.21, H], [0.31, 1 - H]], [[0.41, H], [0.51, 1 - H]], [[0.06, 0.36], [0.64, 0.36]], [[0.08, 0.64], [0.66, 0.64]]] },
  I: { advance: STROKE, strokes: [[[H, H], [H, 1 - H]]] },
  T: { advance: 0.62, strokes: [[[H, 1 - H], [0.62 - H, 1 - H]], [[0.31, H], [0.31, 1 - H]]] },
  E: { advance: 0.5, strokes: [[[H, H], [H, 1 - H]], [[H, 1 - H], [0.5 - H, 1 - H]], [[H, 0.5], [0.46 - H, 0.5]], [[H, H], [0.5 - H, H]]] },
  F: { advance: 0.5, strokes: [[[H, H], [H, 1 - H]], [[H, 1 - H], [0.5 - H, 1 - H]], [[H, 0.52], [0.46 - H, 0.52]]] },
  N: { advance: 0.64, strokes: [[[H, H], [H, 1 - H]], [[0.64 - H, H], [0.64 - H, 1 - H]], [[0.17, 0.8], [0.47, 0.2]]] },
  Y: { advance: 0.66, strokes: [[[H, 1 - H], [0.33, 0.44]], [[0.66 - H, 1 - H], [0.33, 0.44]], [[0.33, H], [0.33, 0.46]]] },
  O: {
    advance: 0.64,
    strokes: [[...arc(0.32, 0.68, 0.19, 0, Math.PI), ...arc(0.32, 0.32, 0.19, Math.PI, 2 * Math.PI), [0.51, 0.68]]],
  },
  G: {
    advance: 0.64,
    strokes: [
      [...arc(0.32, 0.68, 0.19, 0.35, Math.PI, 10), ...arc(0.32, 0.32, 0.19, Math.PI, 2 * Math.PI), [0.51, 0.47], [0.34, 0.47]],
    ],
  },
  S: {
    advance: 0.63,
    strokes: [[...arc(0.315, 0.685, 0.185, 0.3, 3 * UP), ...arc(0.315, 0.315, 0.185, UP, -Math.PI - 0.3)]],
  },
  t: { advance: 0.42, strokes: [[[0.21, H], [0.21, 1 - H]], [[0.06, 0.6], [0.38, 0.6]]] },
  e: { advance: 0.62, strokes: [[[0.13, 0.36], [0.53, 0.36]], arc(0.31, 0.35, 0.22, 0, 2 * Math.PI - 0.7, 16)] },
}

/** The letters a sign can show. */
export const glyphFor = (letter: string): Glyph | null => GLYPHS[letter] ?? null

/** Each piece's width, at its natural size. Metres. */
export function pieceWidth(piece: SignPiece): number {
  if (piece.wide !== undefined) return piece.wide
  if (piece.plank) return piece.tall * 0.22
  const letters = [...piece.text].map((letter) => glyphFor(letter)?.advance ?? 0)
  return piece.tall * (letters.reduce((sum, advance) => sum + advance, 0) + LETTER_GAP * Math.max(0, letters.length - 1))
}

/**
 * Where each piece goes along the sign, from its left end, and how much the letters are
 * spread or squeezed to fill its length. Metres.
 */
export function layOut(sign: Pick<Sign, 'pieces' | 'wide' | 'gap'>): { starts: number[]; stretch: number; length: number } {
  const widths = sign.pieces.map(pieceWidth)
  const gaps = sign.pieces.slice(1).map((piece, i) => (sign.gap ?? PIECE_GAP) * Math.min(piece.tall, sign.pieces[i]!.tall))
  const natural = widths.reduce((sum, width) => sum + width, 0) + gaps.reduce((sum, gap) => sum + gap, 0)
  const stretch = sign.wide && natural > 0 ? sign.wide / natural : 1
  const starts: number[] = []
  let x = 0
  sign.pieces.forEach((_, i) => {
    starts.push(x * stretch)
    x += widths[i]! + (gaps[i] ?? 0)
  })
  return { starts, stretch, length: natural * stretch }
}

/**
 * The ground kept clear of trees for a photo: where the sign stands, and in front of it, where
 * people stand to take the picture. Trees behind it stay. `within` is in metres either side of `path`.
 */
export function clearing(sign: Sign): { path: LatLon[]; within: number } {
  const within = layOut(sign).length / 2 + 2
  const front = (sign.reads + 90) % 360
  return { path: [destination(sign.at, within - 1.5, front), destination(sign.at, within + 20, front)], within }
}
