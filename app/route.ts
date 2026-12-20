import { createFollower, remaining } from '../core/follow.ts'
import type { Difficulty } from '../core/graph.ts'
import { nearestRuns, type Spot } from '../core/locate.ts'
import { destinations, type Destination } from '../core/places.ts'
import type { ResortPack } from '../core/resort.ts'
import { findRoute, mainLifts, upTo, type Route, type Step } from '../core/route.ts'
import type { Fix } from '../core/types.ts'
import { byId } from './dom.ts'
import type { Here } from './here.ts'
import type { Switcher } from './views/switcher.ts'
import { COLOUR_NAMES, describeLine, metres, sign } from './words.ts'

/** Off the pistes, routes start at the nearest run, if it is this close. Metres. */
const REACH = 500
/** Further from a run than this is worth mentioning. Metres. */
const OFF_PISTE = 50
const LIMITS: Difficulty[] = ['easy', 'intermediate', 'advanced']
const GROUPS: [title: string, kinds: Destination['kind'][]][] = [
  ['Lifts', ['lift']],
  ['Runs', ['run']],
  ['Food and drink', ['restaurant']],
  ['Car parks', ['parking']],
  ['Villages and passes', ['settlement', 'col', 'peak']],
]

const minutes = (seconds: number) => `about ${Math.max(1, Math.round(seconds / 60))}\u00a0min`
const instruction = (step: Step) =>
  step.kind === 'lift'
    ? `Ride ${step.name}`
    : !step.difficulty
      ? `Follow ${step.name ?? 'the connecting path'}`
      : `Ski ${step.name ? describeLine(step) : `the unnamed ${COLOUR_NAMES[step.difficulty]} run`}`

interface Trip {
  to: Destination
  hardest: Difficulty
  route: Route
  /** Null when only looking, from somewhere other than the resort. */
  follow: ReturnType<typeof createFollower> | null
  along: number
  /** They have been told about this new route, and have not reached it yet. */
  told: boolean
}

/** Finds the way to a lift, run or place, and guides the skier there. Works with no signal. */
export function setUpRoute(pack: ResortPack, views: Switcher, here: Here, say: (text: string) => void) {
  const { graph } = pack
  const picker = byId('picker') as HTMLDialogElement
  const details = byId('steps') as HTMLDialogElement
  let fix: Fix | null = null
  let trip: Trip | null = null

  /** Where to start from: their run or lift, the nearest run, or the bottom of the resort if they are away. */
  const origin = (): Spot | null => {
    if (!fix) {
      const lowest = mainLifts(graph).reduce((a, b) => (b.path[0]!.ele < a.path[0]!.ele ? b : a))
      return { edge: graph.edges.indexOf(lowest), along: 0, away: 0 }
    }
    return here.spot() ?? nearestRuns(graph, fix, REACH).sort((a, b) => a.away - b.away)[0] ?? null
  }

  const draw = () => {
    here.yield(trip !== null)
    byId('route').hidden = trip === null
    if (!trip) return
    const { to, route, follow, along } = trip
    const left = remaining(route, along)
    const [now, next] = left.steps
    const start = origin()
    if (now) byId('route-now').replaceChildren(sign(now), instruction(now))
    else byId('route-now').textContent = 'You’re nearly there'
    byId('route-next').textContent = !now
      ? ''
      : follow && start && along === 0 && start.away > OFF_PISTE
        ? `Starts ${metres(start.away)} from you`
        : next
          ? `In ${metres(now.metres)}: ${next.kind === 'lift' ? `${next.name} lift` : describeLine(next)}`
          : `${to.name} in ${metres(now.metres)}`
    const from = follow ? '' : `From the ${graph.edges[origin()!.edge]!.name} lift. `
    byId('route-total').textContent = `${from}To ${to.name}: ${minutes(left.seconds)}, ${metres(left.metres)}`
    byId('steps-title').textContent = to.name
    byId('steps-list').replaceChildren(
      ...left.steps.map((step) => {
        const item = document.createElement('li')
        const length = document.createElement('span')
        length.textContent = metres(step.metres)
        item.append(sign(step), instruction(step), length)
        return item
      }),
    )
    const walk = route.end.away
    byId('steps-end').textContent = walk > OFF_PISTE ? `Then ${metres(walk)} from the run to ${to.name}.` : ''
  }

  const plan = (to: Destination, hardest: Difficulty): boolean => {
    const start = origin()
    const route = start && findRoute(graph, start, to.goals, upTo(hardest))
    if (!route) return false
    trip = { to, hardest, route, follow: fix && createFollower(route.path), along: 0, told: false }
    views.showPath([route.path])
    return true
  }

  const finish = () => {
    trip = null
    views.showPath([])
    draw()
  }

  const choose = (to: Destination) => {
    const hardest = (picker.querySelector('input:checked') as HTMLInputElement).value as Difficulty
    const problem = byId('picker-problem')
    problem.hidden = true
    if (plan(to, hardest)) {
      picker.close()
      return draw()
    }
    const start = origin()
    const harder = start && LIMITS.slice(LIMITS.indexOf(hardest) + 1).find((limit) => findRoute(graph, start, to.goals, upTo(limit)))
    problem.textContent = !start
      ? 'You’re too far from the runs to plan a route.'
      : harder
        ? `You can’t get to ${to.name} without a ${COLOUR_NAMES[harder]} run.`
        : `There’s no way to ${to.name} from here.`
    problem.hidden = false
    problem.scrollIntoView({ block: 'nearest' })
  }

  const all = destinations(pack)
  byId('picker-list').replaceChildren(
    ...GROUPS.flatMap(([title, kinds]) => {
      const group = all.filter((to) => kinds.includes(to.kind))
      if (group.length === 0) return []
      const section = document.createElement('details')
      const summary = document.createElement('summary')
      summary.textContent = title
      section.append(
        summary,
        ...group.map((to) => {
          const button = document.createElement('button')
          button.type = 'button'
          button.className = 'choice'
          if (to.kind === 'lift' || to.kind === 'run') button.append(sign({ ...to, kind: to.kind }))
          button.append(to.name)
          button.addEventListener('click', () => choose(to))
          return button
        }),
      )
      return [section]
    }),
  )

  byId('go').addEventListener('click', () => {
    byId('picker-problem').hidden = true
    picker.showModal()
  })
  byId('route-steps').addEventListener('click', () => details.showModal())
  byId('route-end').addEventListener('click', finish)

  return {
    /** Call with each position, or null when they are not at the resort. */
    onFix(next: Fix | null) {
      const arrivedAtResort = next && !fix
      const left = fix && !next
      fix = next
      if (!trip) return
      if (arrivedAtResort || left) {
        if (!plan(trip.to, trip.hardest)) return finish()
        return draw()
      }
      if (!next || !trip.follow) return
      const progress = trip.follow(next)
      if (progress.state === 'arrived') {
        say(`You’ve arrived at ${trip.to.name}.`)
        return finish()
      }
      trip.along = progress.along
      if (progress.state === 'off') {
        // With no way found, keep the old route on screen: it may be a short detour.
        const { told } = trip
        if (plan(trip.to, trip.hardest)) {
          if (!told) say('You left the route, so here’s a new one.')
          trip.told = true
        }
      } else if (progress.along > 0) trip.told = false
      draw()
    },
  }
}
