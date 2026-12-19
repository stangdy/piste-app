export interface LatLon {
  lat: number
  lon: number
}

/** One position reading, in the same form on every platform. */
export interface Fix extends LatLon {
  /** Radius of the accuracy circle, in metres. */
  accuracy: number
  /** Metres, or null if unknown. */
  altitude: number | null
  /** Direction of travel in degrees clockwise from north, or null if unknown. */
  course: number | null
  /** Metres per second, or null if unknown. */
  speed: number | null
  /** Milliseconds since the Unix epoch. */
  time: number
}
