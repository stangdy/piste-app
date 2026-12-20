import { distance } from '../core/geo.ts'
import { locate, wholeLine, type Spot } from '../core/locate.ts'
import type { ResortPack } from '../core/resort.ts'
import { mainLifts, nextLift } from '../core/route.ts'
import type { Fix } from '../core/types.ts'
import { byId } from './dom.ts'
import type { Switcher } from './views/switcher.ts'
import { describeLine, metres, sign } from './words.ts'

/** Closer than this, they are at the lift. Metres. */
const AT_THE_LIFT = 40

export type Here = ReturnType<typeof setUpHere>

/** Says which run or lift the skier is on and where the next lift is, and highlights the run. */
export function setUpHere(pack: ResortPack, views: Switcher) {
  const { graph } = pack
  let spot: Spot | null = null
  let highlighted: string | null = null
  let latest: Fix | null = null
  /** A route takes this card's place, and the highlight. */
  let yielding = false

  const liftText = (fix: Fix): string => {
    const onLift = spot && graph.edges[spot.edge]!.kind === 'lift'
    const next = spot && nextLift(graph, spot)
    if (next) {
      if (!onLift && next.metres < AT_THE_LIFT) return `You’re at the ${next.lift.name} lift`
      return `${onLift ? 'Next' : 'Nearest'} lift: ${next.lift.name}, ${metres(next.metres)}${onLift ? ' from the top' : ''}`
    }
    const lifts = mainLifts(graph).map((lift) => ({ lift, away: distance(fix, lift.path[0]!) }))
    const nearest = lifts.reduce((a, b) => (b.away < a.away ? b : a))
    return `Nearest lift: ${nearest.lift.name}, ${metres(nearest.away)} in a straight line`
  }

  const draw = () => {
    const fix = latest
    byId('here').hidden = fix === null || yielding
    if (yielding) return
    const edge = spot && graph.edges[spot.edge]!
    if (fix) {
      byId('here-name').replaceChildren(...(edge ? [sign(edge), describeLine(edge)] : ['Not on a run or lift']))
      byId('here-lift').textContent = liftText(fix)
    }
    const key = edge && `${edge.kind}:${edge.name ?? edge.line}`
    if (key !== highlighted) views.showPath(edge ? wholeLine(graph, edge).map((part) => part.path) : [])
    highlighted = key
  }

  return {
    /** The run or lift they are on, if any. */
    spot: () => spot,
    /** Call with each position, or null when they are not at the resort. */
    onFix(fix: Fix | null) {
      latest = fix
      spot = fix && locate(graph, fix, spot)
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
