import type { Trace } from './drawn-map.ts'
import type { Fingerprint } from './fingerprint.ts'
import type { Difficulty, Graph, Point } from './graph.ts'
import type { Sign, SignConfig } from './signs.ts'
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
  /** For pictures, the id of a drawn map whose place names (villages, peaks, lakes) go on top. */
  names?: string
  attribution: string
}

export interface EmergencyNumber {
  /** Follows "Call". */
  name: string
  /** As dialled, with the country code if it has one. */
  phone: string
  /** The number as people write it, or where it works. */
  shown: string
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
  /** The day the heights, roads, buildings and trees were last taken from there, for the credits. */
  ignDate: string
  /** Ends further than this from any line are reported, not joined. Metres. */
  joinDistance: number
  /** Lift names as mapped, with other names used for them. The build fails if one is missing. */
  lifts: Record<string, string[]>
  /** Lifts with toilets at the bottom that the resort lists but the map data lacks. */
  toiletsAtLifts: string[]
  /** Who to call for help, the best first. Only numbers the resort itself publishes. */
  emergency: EmergencyNumber[]
  /** The resort's time zone, such as Europe/Paris: times are shown as its clocks show them. */
  timeZone: string
  /** Opening hours per lift and season, as the resort publishes them. Null until they are known. */
  liftHours: LiftSeason[] | null
  /** Where the resort says which lifts are running now. Null until the resort gives access. */
  liftFeed: LiftFeed | null
  /** The resort's webcams, where they stand on its piste map. */
  webcams: Webcam<WebcamPlace>[]
  baseMaps: BaseMap[]
  /** OSM ways to ignore: mapping mistakes, or lifts that are not for skiing. */
  leaveOut?: number[]
  /** OSM ways to keep although they lie just outside the resort's area. */
  include?: number[]
  /** Where the resort's own map or run list differs from OSM, the resort is right. */
  corrections?: { ways: number[]; difficulty?: Difficulty; name?: string; note: string }[]
  /**
   * Places where skiers can pass but the map misses it: pairs of OSM node ids, joined by a short
   * path that can be taken both ways. Each is checked on the satellite map; see `note`.
   */
  links?: { nodes: [number, number]; note: string }[]
  /** Lifts in a beginners' area of their own, which need not connect to the rest. */
  standalone?: string[]
  /** Big letters spelling the resort's name, for photos. */
  signs?: SignConfig[]
}

/** One season's lift hours. */
export interface LiftSeason {
  /** First and last days, as YYYY-MM-DD. */
  from: string
  to: string
  /** By lift name: when it runs, such as "09:00-16:45", in more than one spell if it stops for lunch. */
  lifts: Record<string, string[]>
}

/** The resort's own live status for its lifts. */
export interface LiftFeed {
  url: string
  /** How the answer is laid out. Each needs its own reader in the app. */
  format: 'example'
  /** False until the resort agrees to the app using it. Until then, the app never asks it. */
  approved: boolean
}

export interface WebcamPlace {
  lift: string
  end: 'top' | 'bottom'
}

/** A webcam. Its picture is shown in the app only once the resort agrees; until then, a link opens its page. */
export interface Webcam<Where = Point> {
  name: string
  /** The resort's page that shows it. */
  page: string
  /** An address for its live picture, to show inside the app. */
  picture: string
  approved: boolean
  at: Where
}

export interface Area {
  name: string | null
  difficulty: Difficulty | null
  ring: LatLon[]
}

export interface Place {
  kind: 'restaurant' | 'toilets' | 'peak' | 'col' | 'parking' | 'settlement'
  name: string
  at: Point
}

/** What a lift looks like, to draw it. */
export interface LiftStyle {
  /** A train is a funicular: it runs on rails, in the open or in a tunnel. */
  /** A tram is a cable car: one big cabin each way, shuttling. */
  type: 'chair' | 'cabin' | 'tram' | 'drag' | 'carpet' | 'train'
  /** Chairs with a windshield that closes over them. */
  bubble: boolean
  /** What a drag lift pulls with: a T-bar for two, a button (a disc) for one, or handles on a rope. */
  bar?: 'T' | 'button' | 'rope'
  /** Runs in a tunnel, as a funicular may. */
  underground?: boolean
  /** Metres between one chair or cabin and the next. */
  apart: number
}

/** Part of one page of a PDF, the first page being 1. */
export interface PdfPart {
  number: number
  left: number
  top: number
  width: number
  height: number
  scale: number
}

/** The resort's own piste map. The image is never shipped: each phone fetches it from the resort. */
export interface OfficialMap {
  url: string
  /** Where the drawing is in a PDF: part of one page, in points from its top left, drawn `scale` pixels to the point. */
  page?: PdfPart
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
/** A road, as one line from end to end or junction to junction. */
export interface Road {
  /** One of the main roads, with more traffic and the buses. */
  main: boolean
  /** Its points one after another: latitude, longitude and height in metres, three numbers each. */
  path: number[]
}

export interface ResortPack {
  id: string
  name: string
  bbox: Box
  /** What terrain.webp and scenery.bin cover. */
  terrain: Box
  /** When the OpenStreetMap data was current. */
  mapDate: string
  /** When the heights, roads, buildings and trees were last taken from IGN: a day, as 2026-12-23. */
  ignDate: string
  attribution: string[]
  baseMaps: BaseMap[]
  liftAliases: Record<string, string[]>
  boundary: LatLon[]
  areas: Area[]
  places: Place[]
  emergency: EmergencyNumber[]
  /** The resort's time zone, such as Europe/Paris: times are shown as its clocks show them. */
  timeZone: string
  liftHours: LiftSeason[] | null
  liftFeed: LiftFeed | null
  webcams: Webcam[]
  /** By name. */
  liftStyles: Record<string, LiftStyle>
  official: OfficialMap | null
  graph: Graph
  /** Roads for the traffic on the 3D map. Empty where none were downloaded. */
  roads: Road[]
  /** Big letters for photos, drawn in 3D. */
  signs?: Sign[]
}

/**
 * Another resort they are in, if they have left the one shown for it: worth offering to switch to.
 * Null while they are in the one shown, or in none of them.
 */
export function otherResortAt(here: LatLon, resorts: readonly { id: string; bbox: Box }[], current: string): string | null {
  const inside = ({ bbox: [south, west, north, east] }: { bbox: Box }) => here.lat >= south && here.lat <= north && here.lon >= west && here.lon <= east
  if (resorts.some((resort) => resort.id === current && inside(resort))) return null
  return resorts.find((resort) => resort.id !== current && inside(resort))?.id ?? null
}
