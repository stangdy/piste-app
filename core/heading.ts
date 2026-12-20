import type { Fix } from './types.ts'

/** Faster than this, GPS knows the direction better than the compass, which lifts and magnets upset. Metres per second. */
const MOVING = 2
/** A direction of travel older than this says nothing about now. Milliseconds. */
const STALE = 5000

/** Any angle as degrees from 0 up to 360. */
export const normalise = (degrees: number) => ((degrees % 360) + 360) % 360

/** The shortest turn from one direction to another: -180 to 180, clockwise positive. */
export const turnBetween = (from: number, to: number) => normalise(to - from + 180) - 180

/** Part of the way from one direction to another, the short way round. */
export const turnTowards = (from: number, to: number, share: number) => normalise(from + turnBetween(from, to) * share)

/** Which way someone faces: their direction of travel when moving, otherwise the compass. Null if unknown. */
export function facing(compass: number | null, fix: Fix | null, now: number): number | null {
  const moving = fix && fix.course !== null && (fix.speed ?? 0) >= MOVING && now - fix.time < STALE
  return moving ? fix.course : compass
}

/**
 * Compass direction of a phone from its orientation angles, in degrees. Works lying
 * flat and held upright: it uses whichever of the top edge and the back faces sideways.
 */
export function headingFromAngles(alpha: number, beta: number, gamma: number): number {
  const [a, b, g] = [alpha, beta, gamma].map((angle) => (angle * Math.PI) / 180) as [number, number, number]
  const east = -Math.sin(a) * Math.cos(b) - Math.cos(a) * Math.sin(g) - Math.sin(a) * Math.sin(b) * Math.cos(g)
  const north = Math.cos(a) * Math.cos(b) - Math.sin(a) * Math.sin(g) + Math.cos(a) * Math.sin(b) * Math.cos(g)
  return normalise((Math.atan2(east, north) * 180) / Math.PI)
}
