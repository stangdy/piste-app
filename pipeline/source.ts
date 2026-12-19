import type { LatLon } from '../core/types.ts'

export interface OsmElement {
  type: 'node' | 'way' | 'relation'
  id: number
  tags?: Record<string, string>
  lat?: number
  lon?: number
  nodes?: number[]
  geometry?: LatLon[]
  center?: LatLon
}

/** resorts/<id>/source.json: downloaded data, kept so builds are repeatable offline. */
export interface Source {
  mapDate: string
  elements: OsmElement[]
  /** Metres above sea level, by coordinate key. */
  heights: Record<string, number>
}

export const coordinateKey = (p: LatLon) => `${p.lat.toFixed(7)},${p.lon.toFixed(7)}`

/** The single position that stands for an element, such as a restaurant's centre. */
export function positionOf(element: OsmElement): LatLon | null {
  if (element.lat !== undefined && element.lon !== undefined) return { lat: element.lat, lon: element.lon }
  if (element.center) return element.center
  return element.geometry?.[0] ?? null
}
