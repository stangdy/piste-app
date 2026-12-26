import { starButton, type Favourites } from './favourites.ts'
import { createFollower, remaining, split, turnAt } from '../core/follow.ts'
import { clockIn } from '../core/clock.ts'
import { bearing, distance, pathLength, stretch } from '../core/geo.ts'
import type { Difficulty } from '../core/graph.ts'
import { nearestRuns, type Spot } from '../core/locate.ts'
import { destinations, quickest, type Destination } from '../core/places.ts'
import type { Place, ResortPack } from '../core/resort.ts'
import { createRide } from '../core/ride.ts'
import { REACH, startFor } from '../core/start.ts'
import { findRoute, harderThan, startsFrom, upTo, type Route, type Step } from '../core/route.ts'
import type { Fix } from '../core/types.ts'
import { byId, freeSpace } from './dom.ts'
import { popOut } from './popout.ts'
import type { Heading } from './heading.ts'
import type { Here } from './here.ts'
import { badgeOf, HERE_BADGE } from './marks.ts'
import { mode, setMode } from './mode.ts'
import type { Platform, Stop } from './platform/types.ts'
import type { Switcher } from './views/switcher.ts'
import { t } from './i18n.ts'
import { describeLine, lineName, metres, runName, sign } from './words.ts'

/** Further from a run than this is worth mentioning. Metres. */
const OFF_PISTE = 50
/** Closer than this, they can see it. Metres. */
const RIGHT_HERE = 50
/** This close to the next thing, it matters more than the current one. Metres. */
const SOON = 150
/** How far ahead to look for the way the route goes. Metres. */
const AHEAD = 60
/** The demo moves with every frame, but the instructions keep up at this pace, or after this far. Milliseconds and metres. */
const DEMO_STEP = 250
const DEMO_STRIDE = 30
/** How long the map has to move to a route before a glow runs along it. Milliseconds. */
const GLOW_AFTER = 700
/** While they look at a route, how long from one glow to the next. Milliseconds. */
const GLOW_AGAIN = 5000
/** After a pause, the demo carries on instead of catching up. Seconds. */
const LONGEST_FRAME = 0.1
const LIMITS: Difficulty[] = ['novice', 'easy', 'intermediate', 'advanced']

const minutes = (seconds: number) => `${Math.max(1, Math.round(seconds / 60))}\u00a0min`
const called = (step: Step) => (step.kind === 'lift' ? (step.name ? t('the {name} lift', { name: step.name }) : t('the lift')) : lineName(step))
/** `short` leaves out a run's colour in words, for where its colour mark is beside it, as in the banner. */
const instruction = (step: Step, short = false) =>
  step.kind === 'lift'
    ? t('Ride {name}', { name: step.name ?? t('the lift') })
    : !step.difficulty
      ? step.name ? t('Follow {name}', { name: step.name }) : t('Follow the connecting path')
      : step.name ? t('Ski {name}', { name: short ? step.name : describeLine(step) }) : t('Ski the unnamed {run}', { run: runName(step.difficulty) })

/** "Then" and where next, with its colour mark in front of its name, and no colour in words. */
const thenOn = (step: Step): (string | Node)[] => {
  const place = step.kind === 'lift' || !step.name || !step.difficulty ? called(step) : step.name
  const [before = '', after = ''] = t('Then {place}', { place: '\u0000' }).split('\u0000')
  return [before, sign(step), place, after].filter((part) => part !== '')
}

/** Why there is no route, and the colour they would have to accept for there to be one. */
export interface Trouble {
  text: string
  harder: Difficulty | null
  /** There is no way at all, whatever they accept. */
  route?: false
  /** There is a way, but it takes runs harder than they chose, such as the one they're on: they're asked first. */
  warns?: boolean
  /** What to ask, when it warns. */
  why?: string
}

/** One end of a route. `here` is where they are. */
type End = Destination & { here?: true }
/** Where a route starts: chosen by the app, or where they are, or somewhere they have chosen. */
type From = 'auto' | 'here' | Destination

/** Where a route starts, once worked out. */
interface Begin {
  spots: Spot[]
  end: End
  /** Somewhere they chose, so the way can be looked at, not followed from where they are. */
  chosen: boolean
}

const same = (a: Destination, b: Destination) => a.kind === b.kind && a.name === b.name

interface Trip {
  to: End
  from: From
  begin: Begin
  /** Setting off with a walk to a lift, which is not leaving the route. */
  walk: boolean
  /** The hardest run they asked for. */
  preferred: Difficulty
  /** The hardest they have agreed to for this trip. */
  hardest: Difficulty
  /** There was no way without something harder than they asked for. */
  stretched: boolean
  route: Route
  follow: ReturnType<typeof createFollower>
  length: number
  along: number
  /** They have been told about this new route, and have not reached it yet. */
  told: boolean
  arrived: boolean
  /** Told whether they backed out before setting off, or came to the end of the trip. */
  onClose: (how: 'back' | 'ended') => void
}

/** The sign beside the instruction: what to do next, seen from where they are heading. */
const SIGNS = {
  straight: 'M12 21V4M6 10l6-6 6 6',
  right: 'M7 21v-8a4 4 0 0 1 4-4h8M14.5 4.5 19 9l-4.5 4.5',
  left: 'M17 21v-8a4 4 0 0 0-4-4H5M9.5 4.5 5 9l4.5 4.5',
  lift: 'M3 7 21 3M12 5v5M7 10h10v3H7zM8 13v5h9',
  arrived: 'M6 22V3h12l-3 4.5 3 4.5H6',
}

export type RouteGuide = ReturnType<typeof setUpRoute>

interface Surroundings {
  platform: Platform
  pack: ResortPack
  views: Switcher
  here: Here
  heading: Heading
  /** Centres the map on the skier. */
  follow: () => void
  /** Shows a made-up position, until called with null. */
  pretend: (fix: Fix | null) => void
  glide: (fix: Fix, seconds: number) => void
  /** On while really navigating, so readings carry on with the screen locked. */
  onTheWay: (on: boolean) => void
  say: (text: string, symbol?: string) => void
  favourites: Favourites
}

/** Finds the way to a lift, run, place or pin, shows it, and guides the skier there. Works with no signal. */
export function setUpRoute({ platform, pack, views, here, heading, follow, pretend, glide, onTheWay, say, favourites }: Surroundings) {
  const { graph } = pack
  const places = destinations(pack)
  const details = byId('steps') as HTMLDialogElement
  let fix: Fix | null = null
  let trip: Trip | null = null
  let letSleep: Stop | null = null
  /** The next frame of a demo, if one is playing. */
  let demo: number | null = null
  /** Whether the trip under way is a preview, set before anything about it is drawn. */
  let previewing = false
  /** A buzz in the pocket, only on a real trip: a preview is only to look at. */
  const feel = (kind: Parameters<Platform['feel']>[0]) => {
    if (!previewing) platform.feel(kind)
  }

  /** No run or lift near enough to set off from, or not at the resort at all: a way can be looked at, not started. */
  let stranded = true
  const isStranded = () => !fix || (here.spot() === null && nearestRuns(graph, fix, REACH).length === 0)

  /** Where a route starts. There is always somewhere, so a way can always be looked at. */
  const begin = (from: From = 'auto'): Begin | null => {
    if (typeof from === 'object') return { spots: from.goals, end: from, chosen: true }
    const start = startFor(graph, fix, here.spot(), from === 'here')
    if (!start) return null
    const { spot } = start
    const end: End = start.here
      ? { kind: 'pin', name: t('My location'), difficulty: null, goals: [{ ...spot, away: 0 }], here: true }
      : { kind: 'lift', name: graph.edges[spot.edge]!.name ?? t('the lift'), difficulty: null, goals: [{ ...spot, away: 0 }] }
    return { spots: [spot], end, chosen: false }
  }
  const originLift = () => begin()?.end.name ?? ''
  const hardest = () => (document.querySelector('input[name="hardest"]:checked') as HTMLInputElement).value as Difficulty

  /** The way there, or why there isn't one. */
  const find = (to: Destination, limit = hardest(), from: From = 'auto'): Route | Trouble => {
    const start = begin(from)
    if (!start) return { text: t('You’re too far from the runs to plan a route.'), harder: null, route: false }
    const search = (allow: ReturnType<typeof upTo>) => findRoute(graph, start.spots.flatMap((spot) => startsFrom(graph, spot, allow)), to.goals, allow)
    const route = search(upTo(limit))
    // Beside it already, its card still shows. Only two ends they chose can be too alike to join.
    if (route && start.chosen && route.path.length < 2) return { text: t('The start and the destination are in the same place.'), harder: null, route: false }
    if (route) return route
    const harder = LIMITS.slice(LIMITS.indexOf(limit) + 1).find((each) => search(upTo(each)))
    return harder
      ? { text: t('You can’t get to {place} without a {run}.', { place: to.name, run: runName(harder) }), harder }
      : { text: start.chosen ? t('There’s no way from {start} to {place}.', { start: start.end.name, place: to.name }) : t('There’s no way to {place} from here.', { place: to.name }), harder: null, route: false }
  }

  /** Each step, with its colour mark; `from` is how far along the route the first one starts, in metres. */
  const drawSteps = (steps: Step[], from = 0) => {
    const { to, route } = trip!
    byId('steps-title').textContent = to.name
    let start = from
    byId('steps-list').replaceChildren(
      ...steps.map((step, i) => {
        const item = document.createElement('li')
        const length = document.createElement('span')
        length.textContent = metres(step.metres)
        item.append(sign(step), instruction(step, true), length)
        // Which way it turns onto it, for the phone's list of steps under its banner (app/native-cards.ts).
        item.dataset['way'] = step.kind === 'lift' ? 'lift' : i === 0 ? 'straight' : turnAt(route.path, start)
        start += step.metres
        return item
      }),
    )
    const walk = route.end.away
    byId('steps-end').textContent = walk > OFF_PISTE ? t('Then {distance} from the run to {place}.', { distance: metres(walk), place: to.name }) : ''
  }

  // Where they're heading, its star: they can star it, or unstar it, on the way there. Pins are kept already.
  const drawStar = starButton(byId('preview-favourite'), favourites, () => (trip && trip.to.kind !== 'pin' ? `${trip.to.kind}:${trip.to.name}` : null))
  /** One end of the route on its card: its badge and name. Tapped, it can be changed (app/picker.ts). */
  const drawEnd = (id: string, end: End, words: string) => {
    const button = byId(id)
    const [colour, symbol] = end.here ? HERE_BADGE : badgeOf(end)
    const badge = document.createElement('i')
    badge.className = 'badge'
    badge.style.setProperty('--badge', colour)
    const name = document.createElement('b')
    name.textContent = end.name
    button.dataset['symbol'] = symbol
    button.dataset['colour'] = colour
    button.setAttribute('aria-label', words)
    button.replaceChildren(badge, name)
  }
  /** Whether they can be guided along it from where they are, rather than only look at it. */
  const canStart = ({ begin, to }: Trip) => fix !== null && !stranded && !begin.chosen && !to.here
  const drawPreview = (trip: Trip) => {
    const { to, route, preferred, stretched, begin } = trip
    drawEnd('preview-from', begin.end, t('From {place}', { place: begin.end.name }))
    drawEnd('preview-to', to, t('To {place}', { place: to.name }))
    drawStar()
    byId('preview-total').textContent = t('About {time}, {distance}', { time: minutes(route.seconds), distance: metres(route.metres) })
    byId('preview-way').replaceChildren(
      ...route.steps.flatMap((step, i) => [i ? ' › ' : '', sign(step), step.name ?? called(step)]),
    )
    const hard = harderThan(preferred, route)
    // Each with its colour mark, not its colour in words.
    const harder = hard.filter((step, i) => hard.findIndex((other) => lineName(other) === lineName(step)) === i)
    const names = harder.flatMap((step, i) => [i ? ', ' : '', sign(step), lineName(step)])
    byId('preview-warning').hidden = hard.length === 0 && !stretched
    if (names.length) {
      const [before = '', after = ''] = t('Harder than you chose: {names}', { names: '\u0000' }).split('\u0000')
      byId('preview-warning').replaceChildren(before, ...names, after)
    } else byId('preview-warning').textContent = t('Has a short stretch that’s harder than you chose')
    const notes = []
    const off = begin.chosen ? Math.min(...begin.spots.map((spot) => spot.away)) : 0
    if (off > OFF_PISTE) notes.push(t('The route starts on the run, {distance} from {place}.', { distance: metres(off), place: begin.end.name }))
    if (begin.chosen || to.here) {
      if (fix && !stranded) notes.push(t('This is only to look at. To be guided, start from My location.'))
    } else if (!fix) notes.push(t('From the {lift} lift, as you’re not at the resort. Preview it to see how navigation works.', { lift: originLift() }))
    else if (stranded) notes.push(t('From the {lift} lift, the nearest to you, as there’s no run close by. You can start once you’re there.', { lift: originLift() }))
    else if (!begin.end.here) notes.push(t('From the nearest lift, as you’re not on a run.'))
    if (route.end.away > OFF_PISTE) {
      notes.push(t('The route stops on the run, {distance} from {place}. This app can’t guide you off the pistes.', { distance: metres(route.end.away), place: to.name }))
    }
    byId('preview-note').textContent = notes.join(' ')
    byId('preview-note').hidden = notes.length === 0
    // Away from the resort, or from every run, there is only the preview. There, it is the lesser choice.
    byId('preview-start').hidden = !canStart(trip)
    byId('preview-play').classList.toggle('plain', canStart(trip))
    drawSteps(route.steps)
  }

  /** Steps left when they were last told, by a feel, of a turn coming up. */
  let feltAt = -1
  const drawNavigation = ({ to, route, along, length, arrived, walk }: Trip) => {
    const left = remaining(route, along)
    const [now, next] = left.steps
    // A turn coming up is felt once, in the pocket, as well as shown.
    if (!arrived && next && now && now.metres < SOON && feltAt !== left.steps.length) {
      feltAt = left.steps.length
      feel('turn')
    }
    // Still on the way to where it starts.
    const short = along > 0 || !fix ? 0 : walk ? distance(fix, route.path[0]!) : (startFor(graph, fix, here.spot(), true)?.spot.away ?? 0)
    let way: keyof typeof SIGNS = now?.kind === 'lift' ? 'lift' : 'straight'
    let [far, title, after]: [string, (string | Node)[], string | (string | Node)[]] = ['', [], '']
    if (arrived || !now) {
      way = 'arrived'
      title = [arrived ? t('You’ve arrived at {place}', { place: to.name }) : t('You’re nearly there')]
      if (arrived && route.end.away > OFF_PISTE) after = t('Your route ends {distance} from {place}', { distance: metres(route.end.away), place: to.name })
    } else if (short > OFF_PISTE) {
      far = metres(short)
      title = [sign(now), t('Get to {place}', { place: called(now) })]
      after = t('Your route starts there')
    } else if (next && now.metres < SOON) {
      far = t('In {distance}', { distance: metres(now.metres) })
      title = [sign(next), instruction(next, true)]
      way = next.kind === 'lift' ? 'lift' : turnAt(route.path, along + now.metres)
      after = t('For {distance}', { distance: metres(next.metres) })
    } else {
      far = metres(now.metres)
      title = [sign(now), instruction(now, true)]
      after = next ? thenOn(next) : t('Then {place}', { place: to.name })
    }
    byId('banner-way').querySelector('path')!.setAttribute('d', SIGNS[way])
    // Named too, for the phone's own banner to draw (app/native-cards.ts).
    byId('banner-way').dataset['way'] = way
    // A preview is only to look at: nothing on the lock screen or in the Dynamic Island.
    if (!previewing) platform.glance?.show({
      destination: to.name,
      way,
      far,
      now: title.map((part) => (typeof part === 'string' ? part : part.textContent ?? '')).join(' ').trim(),
      next: typeof after === 'string' ? after : after.map((part) => (typeof part === 'string' ? part : part.textContent ?? '')).join(''),
      arrival: clockIn(pack.timeZone, Date.now() + left.seconds * 1000),
      minutes: Math.max(1, Math.round(left.seconds / 60)),
    })
    byId('banner-far').textContent = far
    byId('banner-now').replaceChildren(...title)
    byId('banner-next').replaceChildren(...(typeof after === 'string' ? [after] : after))
    byId('trip-arrived').hidden = !arrived
    for (const figure of byId('trip').querySelectorAll<HTMLElement>('.figure')) figure.hidden = arrived
    // When they'll arrive, by the resort's clocks.
    byId('trip-clock').textContent = clockIn(pack.timeZone, Date.now() + left.seconds * 1000)
    byId('trip-time').textContent = String(Math.max(1, Math.round(left.seconds / 60)))
    ;[byId('trip-far').textContent, byId('trip-unit').textContent] = metres(left.metres).split('\u00a0') as [string, string]
    byId('trip-end').textContent = arrived ? t('Done') : t('End')
    drawSteps(left.steps, along)
    const covered = arrived ? length : along
    const { ahead, done } = split(route, covered)
    views.showRoute(ahead, done)

    const at = (along: number) => stretch(route.path, Math.max(0, along - 1), Math.max(1, along)).at(-1)
    const [from, towards] = [at(Math.max(0, Math.min(along, length - AHEAD))), at(Math.min(length, along + AHEAD))]
    if (from && towards) views.expect(bearing(from, towards))
  }

  const draw = () => {
    here.yield(mode() !== 'browse')
    if (!trip) return
    if (mode() === 'navigate') drawNavigation(trip)
    else drawPreview(trip)
  }

  /** Plans a trip, or returns why it can't be. */
  const plan = (to: End, preferred: Difficulty, limit: Difficulty, onClose: Trip['onClose'], from: From = 'auto'): Trouble | null => {
    // Having agreed to one harder run is no reason to be sent down another.
    const easier = find(to, preferred, from)
    const route = 'text' in easier && limit !== preferred ? find(to, limit, from) : easier
    if ('text' in route) return route
    feltAt = -1
    const starting = begin(from)!
    trip = { to, from, begin: starting, walk: !starting.end.here && !starting.chosen, preferred, hardest: limit, stretched: route !== easier, route, follow: createFollower(route.path), length: pathLength(route.path), along: 0, told: false, arrived: false, onClose }
    views.showPath([])
    views.showRoute(route.pieces)
    // A pin of their own is already there.
    views.showDestination(to.kind === 'pin' ? null : (route.path.at(-1) ?? null))
    return null
  }

  /** Shows which way a route goes, once the map has moved to it. */
  let glowing: ReturnType<typeof setTimeout> | undefined
  const glow = () => {
    clearTimeout(glowing)
    const run = () => {
      if (!trip || mode() !== 'preview') return
      if (!document.hidden) views.glow(trip.route.path)
      // Once is enough for anyone who has asked their phone for less movement.
      if (!matchMedia('(prefers-reduced-motion: reduce)').matches) glowing = setTimeout(run, GLOW_AGAIN)
    }
    glowing = setTimeout(run, GLOW_AFTER)
  }

  /** Where the map was before a preview began, to go back to when it ends. */
  let beforePreview: ((anyway?: boolean) => boolean) | null = null

  const close = (how: 'back' | 'ended') => {
    const { onClose } = trip!
    const wasDemo = demo !== null
    if (mode() === 'navigate') {
      letSleep?.()
      letSleep = null
      onTheWay(false)
      platform.glance?.end()
      views.lower(false)
      views.expect(null)
      views.straighten()
    }
    trip = null
    views.showRoute()
    views.showDestination(null)
    setMode('browse')
    draw()
    if (wasDemo) {
      cancelAnimationFrame(demo!)
      demo = null
      showDemo(false)
      pretend(null)
    }
    // Nobody has been anywhere after a demo, so it ends back where it was chosen.
    onClose(wasDemo ? 'back' : how)
    // However far the preview went, and wherever the map was moved meanwhile.
    beforePreview?.(true)
    beforePreview = null
  }

  /** Ends a preview's play-through, back on the route as it was before it began, ready to start or play again. */
  const replay = () => {
    if (!trip || demo === null) return
    cancelAnimationFrame(demo)
    demo = null
    showDemo(false)
    letSleep?.()
    letSleep = null
    views.lower(false)
    views.expect(null)
    views.straighten()
    Object.assign(trip, { follow: createFollower(trip.route.path), along: 0, told: false, arrived: false })
    views.showRoute(trip.route.pieces)
    setMode('preview')
    // Back to their real position, which may plan the route afresh from there.
    pretend(null)
    if (!trip) return
    draw()
    beforePreview?.(true)
    beforePreview = null
    glow()
  }

  const recentre = () => {
    follow()
    views.face()
  }

  // A preview's speed: a frosted button showing it, which opens the speeds, each double the last.
  const paceButton = byId('trip-pace')
  const pacePop = byId('pace-pop')
  const paces = [...pacePop.querySelectorAll<HTMLButtonElement>('[data-pace]')]
  let paceStep = 0
  const pace = () => 2 ** paceStep
  const showPace = () => {
    const chosen = paces.find((each) => Number(each.dataset.pace) === paceStep)!
    paceButton.textContent = chosen.textContent
    paceButton.setAttribute('aria-label', `${t('Speed')}: ${chosen.textContent}`)
    for (const each of paces) each.setAttribute('aria-pressed', String(each === chosen))
  }
  const paceMenu = popOut(paceButton, pacePop)
  for (const each of paces)
    each.addEventListener('click', () => {
      paceStep = Number(each.dataset.pace)
      showPace()
      paceMenu.glideAway(150)
    })
  showPace()
  /** Shows the preview's title and speed while one plays. */
  const showDemo = (on: boolean) => {
    document.body.classList.toggle('demo', on)
    byId('trip-preview').hidden = !on
    paceButton.hidden = !on
    if (!on && pacePop.matches(':popover-open')) pacePop.hidePopover()
  }

  /** Plays a trip along the route, for trying things out away from the resort. */
  const startDemo = (route: Route) => {
    const ride = createRide(route.path)
    let last: number | null = null
    let told = { time: 0, along: 0 }
    const frame = (time: number) => {
      const seconds = last === null ? 0 : Math.min(LONGEST_FRAME, (time - last) / 1000)
      last = time
      const { at, course, along, done } = ride(seconds, pace())
      const fix = { ...at, accuracy: 5, altitude: null, course, speed: 10, time: Date.now() }
      // Carries on at the end too, for the map to catch up, and to follow the button that centres it.
      demo = requestAnimationFrame(frame)
      glide(fix, seconds)
      if (trip?.arrived) return
      if (!done && time - told.time < DEMO_STEP && along - told.along < DEMO_STRIDE) return
      told = { time, along }
      pretend(fix)
    }
    showDemo(true)
    demo = requestAnimationFrame(frame)
    const { at, course } = ride(0)
    pretend({ ...at, accuracy: 5, altitude: null, course, speed: 10, time: Date.now() })
  }

  /** Real navigation, or a preview that plays the route without them moving, wherever they are. */
  const start = (preview: boolean) => {
    if (!trip) return
    const real = fix !== null && !preview
    // They may have moved since the route was planned. If that leaves no way, the old one will do.
    if (real) plan(trip.to, trip.preferred, trip.hardest, trip.onClose, trip.from)
    if (!real) beforePreview = views.remember()
    previewing = !real
    setMode('navigate')
    if (!real) startDemo(trip.route)
    views.lower(true)
    draw()
    recentre()
    // Asks for the compass, which most phones allow only straight after a tap.
    if (real) void heading.ask()
    if (real) onTheWay(true)
    void platform.keepAwake.start().then((lock) => {
      if (!lock.ok) return
      if (trip && mode() === 'navigate' && !letSleep) letSleep = lock.value
      else lock.value()
    })
  }

  /** Fits a route being looked at between the controls. */
  const fit = () => {
    if (trip && mode() === 'preview') views.frame([trip.route.path], freeSpace())
  }

  // Glove mode changes how much of the map the card covers.
  for (const box of document.querySelectorAll('input.glove')) {
    box.addEventListener('change', () => requestAnimationFrame(fit))
  }
  /** Changes the route being looked at, or says why it can't be. */
  const replan = (from: From, to: End, limit: Difficulty | null, onClose: Trip['onClose']): Trouble | null => {
    // The lift the app would have chosen itself is somewhere they can set off from.
    const usual = begin()?.end
    const start = typeof from === 'object' && usual && !usual.here && same(from, usual) ? 'auto' : from
    const trouble = plan(to, hardest(), limit ?? hardest(), onClose, start)
    if (trouble) return trouble
    draw()
    fit()
    glow()
    return null
  }
  const swap = (limit: Difficulty | null = null): Trouble | null => trip && replan(trip.to.here ? 'here' : trip.to, trip.begin.end, limit, trip.onClose)
  byId('preview-swap').addEventListener('click', () => {
    const trouble = swap()
    if (!trouble) return
    const { harder } = trouble
    if (!harder) return say(trouble.text)
    void platform.ask({ title: t('Go with a harder run?'), message: trouble.text, yes: t('Show the way'), no: t('Cancel') }).then((yes) => {
      const still = yes && mode() === 'preview' ? swap(harder) : null
      if (still) say(still.text)
    })
  })
  byId('preview-start').addEventListener('click', () => start(false))
  byId('preview-play').addEventListener('click', () => start(true))
  byId('preview-close').addEventListener('click', () => close('back'))
  byId('trip-end').addEventListener('click', () => (demo === null ? close('ended') : replay()))
  byId('recentre').addEventListener('click', recentre)
  for (const id of ['preview-steps', 'banner']) byId(id).addEventListener('click', () => details.showModal())

  return {
    /** Rough time to somewhere in words, or why it can't be reached. */
    estimate(to: Destination): Trouble {
      const route = find(to)
      if ('text' in route) return route
      const text = begin()?.end.here ? t('About {time} away', { time: minutes(route.seconds) }) : t('About {time} away, from the {lift} lift', { time: minutes(route.seconds), lift: originLift() })
      const hard = [...new Set(harderThan(hardest(), route).map((step) => lineName(step)))]
      if (hard.length) return { text, harder: null, warns: true, why: t('The way there takes {names}, harder than you chose.', { names: hard.join(', ') }) }
      return { text, harder: null }
    },
    /** The place of this kind that is quickest to get to, keeping to their colours if any can be reached that way. Or why there isn't one. */
    nearest(kind: Place['kind']): Destination | string {
      const here = fix
      const close = here && pack.places.find((place) => place.kind === kind && distance(here, place.at) < RIGHT_HERE)
      if (close) return t('You’re already there: {place} is {distance} away.', { place: close.name, distance: metres(distance(here, close.at)) })
      const start = begin()?.spots[0]
      if (!start) return t('You’re too far from the runs to plan a route.')
      const options = places.filter((to) => to.kind === kind)
      for (const limit of LIMITS.slice(LIMITS.indexOf(hardest()))) {
        const found = quickest(pack, start, options, upTo(limit))
        if (found) return found
      }
      return t('There’s no way to one from here.')
    },
    /** Shows the way there, ready to start. `limit` allows harder runs than usual, if nothing else will do. If there is no way, says why and changes nothing. */
    preview(to: Destination, limit: Difficulty | null = null, onClose: Trip['onClose'] = () => {}): Trouble | null {
      const problem = plan(to, hardest(), limit ?? hardest(), onClose)
      if (problem) return problem
      setMode('preview')
      draw()
      fit()
      glow()
      return null
    },
    /** Changes one end of the route being looked at. If there is no way, says why and changes nothing. */
    change(which: 'from' | 'to', end: Destination | 'here', limit: Difficulty | null = null): Trouble | null {
      if (!trip || mode() !== 'preview') return null
      const other = which === 'from' ? trip.to : trip.begin.end
      // The other end, chosen again: the two change places.
      if (end === 'here' ? trip.to.here : same(end, other)) return swap(limit)
      if (which === 'from') return replan(end, trip.to, limit, trip.onClose)
      // Somewhere new: closing it goes back to the map, not to where the old one was chosen.
      return end === 'here' ? null : replan(trip.from, end, limit, () => {})
    },
    /** Whether they are at the resort, so that a route can start from where they are. */
    located: () => fix !== null,
    fit,
    /** Puts a route being looked at away, without going back to where it was chosen. */
    dismiss() {
      if (!trip) return
      trip.onClose = () => {}
      close('back')
    },
    onFollow: (on: boolean) => void (byId('recentre').hidden = on),
    /** Call with each position, or null when they are not at the resort. */
    onFix(next: Fix | null) {
      const before = [stranded, fix === null]
      fix = next
      stranded = isStranded()
      const changed = before[0] !== stranded || before[1] !== (fix === null)
      if (!trip || trip.arrived) return
      if (mode() === 'preview') {
        if (changed && plan(trip.to, trip.preferred, trip.hardest, trip.onClose, trip.from)) return close('back')
        return draw()
      }
      // A stray reading from far away is no reason to give up.
      if (!next) return
      const progress = trip.follow(next)
      trip.along = progress.along
      if (progress.state === 'arrived') {
        trip.arrived = true
        feel('arrived')
      }
      // Nowhere near a run is a poor reading, or a walk through the trees: the route they have is still the best there is.
      else if (progress.state === 'off' && !stranded && !(trip.walk && trip.along === 0 && !here.spot())) {
        // With no way found, keep the old route on screen: it may be a short detour.
        const { told } = trip
        // From the nearest run, however they set off.
        const trouble = plan(trip.to, trip.preferred, trip.hardest, trip.onClose, 'here')
        if (!told && (!trouble || trouble.harder)) feel('warning')
        if (!told && !trouble) say(t('You left the route, so here’s a new one.'))
        else if (!told && trouble?.harder) say(t('You left the route. The only way from here has a {run}. To take it, tap End and choose again.', { run: runName(trouble.harder) }))
        if (!trouble || trouble.harder) trip.told = true
      } else if (progress.along > 0) trip.told = false
      draw()
    },
  }
}
