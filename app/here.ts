import { distance } from '../core/geo.ts'
import { t } from './i18n.ts'
import { heightAt, type HeightGauge } from '../core/height.ts'
import { locate, wholeLine, type Spot } from '../core/locate.ts'
import type { ResortPack } from '../core/resort.ts'
import { mainLifts, nextLift } from '../core/route.ts'
import type { Fix } from '../core/types.ts'
import { byId } from './dom.ts'
import type { Switcher } from './views/switcher.ts'
import { lineName, metres, sign } from './words.ts'

/** Closer than this, they are at the lift. Metres. */
const AT_THE_LIFT = 40

export type Here = ReturnType<typeof setUpHere>

/** Closer than this to a run, with GPS this good, it is clear which run someone is on. Metres. */
const TIED_WITHIN = 10

/** Says which run or lift the skier is on, at the top of the map, and highlights it. */
export function setUpHere(pack: ResortPack, views: Switcher, gauge: HeightGauge | null = null) {
  const { graph } = pack
  let spot: Spot | null = null
  let highlighted: string | null = null
  let latest: Fix | null = null
  /** A route takes this card's place, and the highlight. */
  let yielding = false
  /** Where they were when they put this away: it comes back once they are somewhere else. */
  let cleared: string | null = null

  const nearestLift = (fix: Fix) => mainLifts(graph).map((lift) => ({ lift, away: distance(fix, lift.path[0]!) })).reduce((a, b) => (b.away < a.away ? b : a))

  /** Which lift is next, and how far. */
  const liftText = (fix: Fix): string => {
    const onLift = spot && graph.edges[spot.edge]!.kind === 'lift'
    const next = spot && nextLift(graph, spot)
    if (next) {
      if (!onLift && next.metres < AT_THE_LIFT) return t('You’re at the {lift} lift', { lift: next.lift.name ?? '' })
      return t(onLift ? 'Next lift: {lift}, {distance} from the top' : 'Nearest lift: {lift}, {distance}', { lift: next.lift.name ?? '', distance: metres(next.metres) })
    }
    const nearest = nearestLift(fix)
    return t('Nearest lift: {lift}, {distance} in a straight line', { lift: nearest.lift.name ?? '', distance: metres(nearest.away) })
  }

  const placeOf = () => {
    const edge = spot && graph.edges[spot.edge]!
    return edge ? `${edge.kind}:${edge.name ?? edge.line}` : 'off'
  }

  const draw = () => {
    const fix = latest
    const edge = spot && graph.edges[spot.edge]!
    const place = placeOf()
    if (fix && place !== cleared) cleared = null
    byId('here').hidden = fix === null || yielding || cleared !== null
    if (yielding) return
    if (fix) {
      const [before = '', after = ''] = t('You’re on {place}', { place: '\u0000' }).split('\u0000')
      byId('here-name').replaceChildren(...(edge ? [before, sign(edge), lineName(edge), after] : [t('You’re off the runs')]))
    }
    const key = edge && place
    if (key !== highlighted) views.showPath(edge ? wholeLine(graph, edge).map((part) => part.path) : [])
    highlighted = key
  }

  byId('here-close').addEventListener('click', () => {
    cleared = placeOf()
    draw()
  })

  return {
    /** The run or lift they are on, if any. */
    spot: () => spot,
    /** Which lift is next, and how far, in words. */
    lift: () => (latest ? liftText(latest) : null),
    /** What to open for where they are: the run or lift they are on, or the nearest lift. */
    line: () => (spot ? graph.edges[spot.edge]! : latest ? nearestLift(latest).lift : null),
    /** Call with each position, or null when they are not at the resort. */
    onFix(fix: Fix | null) {
      latest = fix
      spot = fix && locate(graph, fix, spot, gauge?.height() ?? null)
      // Clearly on a run: the barometer is tied to the map's height there.
      if (gauge && fix && spot && spot.away < TIED_WITHIN && fix.accuracy <= TIED_WITHIN && graph.edges[spot.edge]!.kind === 'run') {
        gauge.tie(heightAt(graph.edges[spot.edge]!.path, spot.along))
      }
      draw()
    },
    yield(on: boolean) {
      if (yielding === on) return
      yielding = on
      highlighted = null
      draw()
    },
  }
}
