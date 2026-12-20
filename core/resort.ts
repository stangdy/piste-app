import type { Trace } from './drawn-map.ts'
import type { Fingerprint } from './fingerprint.ts'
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
  /** For maps drawn on the phone, the name of a file in styles/. Pictures have none. */
  style?: string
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

/** The resort's own piste map. The image is never shipped: each phone fetches it from the resort. */
export interface OfficialMap {
  url: string
  /** Change this whenever the drawing or its address does, so phones fetch it again. */
  version: string
  /** How the drawing looks. The traces fit only this one, at any size. */
  fingerprint: Fingerprint
  /** Size the traces are measured in, which need not be the size of the file. */
  width: number
  height: number
  credit: string
  traces: Trace[]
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
  official: OfficialMap | null
  graph: Graph
}
