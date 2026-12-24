import { distance } from './geo.ts'
import type { Fix, LatLon } from './types.ts'

/** Nearer the resort than this, they may be skiing there: nothing is moved. Metres. */
const FAR = 50_000
/** Phones started within the same square of this many degrees are moved alike, so they stay as far apart as they are. */
const SQUARE = 0.02

const middle = (degrees: number) => (Math.floor(degrees / SQUARE) + 0.5) * SQUARE

/** The point that stands for wherever a phone is started, the same for others near it. */
export const anchorFor = ({ lat, lon }: LatLon): LatLon => ({ lat: middle(lat), lon: middle(lon) })

/**
 * For trying the app out from home: a position as far and in the same direction from `there` as it really is
 * from `anchor`. Unchanged if they are anywhere near the resort. Heights at home mean nothing there, so they go.
 */
export function elsewhere(fix: Fix, anchor: LatLon, there: LatLon): Fix {
  if (distance(fix, there) < FAR) return fix
  const squash = Math.cos((anchor.lat * Math.PI) / 180) / Math.cos((there.lat * Math.PI) / 180)
  return { ...fix, lat: there.lat + fix.lat - anchor.lat, lon: there.lon + (fix.lon - anchor.lon) * squash, altitude: null }
}
