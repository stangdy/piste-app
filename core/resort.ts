import type { Difficulty, Graph, Point } from './graph.ts'
import type { LatLon } from './types.ts'

/** South, west, north, east, in degrees. */
export type Box = [number, number, number, number]

/** A background map for the real map view. The first one listed is the default. */
export interface BaseMap {
  id: string
  name: string
  /** Tile address with {z}, {x} and {y}. */
  tiles: string
  maxZoom: number
  attribution: string
}

/** resorts/<id>/resort.json: written by hand, one per resort. */
export interface ResortConfig {
  id: string
  name: string
  /** Everything fetched lies inside this box. */
  bbox: Box
  /** OSM way outlining the ski area, which keeps out neighbouring resorts. */
  boundaryWay: number
  /** Where height data comes from. 'ign' covers France. */
  elevation: 'ign'
  /** Ends further than this from any line are reported, not joined. Metres. */
  joinDistance: number
  /** Lift names as mapped, with other names used for them. The build fails if one is missing. */
  lifts: Record<string, string[]>
  /** Opening hours per lift and season. Null until confirmed with the resort. */
  liftHours: null
  /** Pages or files for the official map. */
  officialMapUrls: string[]
  baseMaps: BaseMap[]
}

export interface Area {
  name: string | null
  difficulty: Difficulty | null
  ring: LatLon[]
}

export interface Place {
  kind: 'restaurant' | 'peak' | 'col' | 'parking' | 'settlement'
  name: string
  at: Point
}

/** resorts/<id>/pack.json: generated, and everything the app knows about a resort. */
export interface ResortPack {
  id: string
  name: string
  bbox: Box
  /** What terrain.png covers. */
  terrain: Box
  /** When the OpenStreetMap data was current. */
  mapDate: string
  attribution: string[]
  baseMaps: BaseMap[]
  liftAliases: Record<string, string[]>
  boundary: LatLon[]
  areas: Area[]
  places: Place[]
  graph: Graph
}
