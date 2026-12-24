import { starButton, type Favourites } from './favourites.ts'
import { distance, nearestOnPath } from '../core/geo.ts'
import type { LatLon } from '../core/types.ts'
import type { Chart } from '../core/card.ts'
import type { Edge } from '../core/graph.ts'
import type { Spot } from '../core/locate.ts'
import { lineAt, lineDetails, liftAfter, liftTo, progress, runsFrom, slopeAt, type LineDetails } from '../core/line-details.ts'
import { destinations, type Destination } from '../core/places.ts'
import type { LiftStyle, ResortPack } from '../core/resort.ts'
import { summariseRun } from '../core/run-summary.ts'
import { byId, freeSpace } from './dom.ts'
import type { Here } from './here.ts'
import { mode, onMode, setMode } from './mode.ts'
import type { RouteGuide } from './route.ts'
import { COLOURS, LIFT_COLOUR, UNGRADED } from './views/layers.ts'
import type { Switcher } from './views/switcher.ts'
import { en, number, phrase, t } from './i18n.ts'
import { colourName, describeLine, lineName, metres, sign } from './words.ts'

/** Places this close to a run are on the way. Metres. */
const BESIDE = 60
/** Lifts further than this from a run aren't how people get to it. Metres. */
const NEAR = 400
/** Flat connections are no place to talk of steepness. */
const FLAT = 0.1
/** Until the page says otherwise. Pixels. */
const HEIGHT = 76
/** Room in the chart for the line's own thickness. */
const EDGE = 6
/** How much taller than life every chart draws heights: a run averaging about 25% fills it. */
const SAME_SCALE = 0.8
const COMPASS = [en('north'), en('north-east'), en('east'), en('south-east'), en('south'), en('south-west'), en('west'), en('north-west')]

const LIFT_NAMES: Record<LiftStyle['type'], string> = { chair: en('chairlift'), cabin: en('gondola'), tram: en('cable car'), drag: en('drag lift'), carpet: en('moving carpet'), train: en('funicular') }

const percent = (slope: number) => `${Math.round(slope * 100)}%`
const height = (ele: number) => `${number(Math.round(ele))}\u00a0m`

interface Surroundings {
  /** Asks yes or no, as the phone's own alert. */
  ask: (question: { title: string; message: string; yes: string; no: string }) => Promise<boolean>
  pack: ResortPack
  views: Switcher
  here: Here
  route: RouteGuide
  sun: { showRun(points: LatLon[] | null): void }
  liftsOpen: { describe(name: string): string | null }
  favourites: Favourites
  follow: () => void
}

/** Tap a run or lift: it stands out, everything else fades, and a card says what it is like. */
/** How long after a run's card opens its sun is worked out, so the map's move starts smoothly. Milliseconds. */
const SUN_AFTER = 400

export function setUpLines({ ask, pack, views, here, route, sun, liftsOpen, favourites, follow }: Surroundings) {
  const { graph } = pack
  const chart = byId('line-chart')
  let open: LineDetails | null = null
  let chosen: number | null = null
  /** Goes back to what was on screen before the first tap. */
  let goBack = () => false

  const destination = ({ edge, start }: LineDetails): Destination => ({
    kind: edge.kind === 'lift' ? 'lift' : 'run',
    name: edge.name ?? describeLine(edge).toLowerCase(),
    difficulty: edge.difficulty,
    goals: [start],
  })

  const facts = (details: LineDetails): (string | (string | Node)[])[] => {
    const { edge, parts, length, steepest, facing, branches } = details
    const out: (string | (string | Node)[])[] = []
    const away = progress(graph, details, here.spot())
    if (away !== null) out.push(t('You’re on it, with {distance} to go.', { distance: metres(length - away) }), `${here.lift()}.`)
    if (edge.kind === 'lift') {
      const open = edge.name ? liftsOpen.describe(edge.name) : null
      if (open) out.push(open)
      // Each run with its colour's dot, as everywhere else.
      const runs = runsFrom(graph, edge)
      if (runs.length) {
        out.push([t('Runs from the top:') + ' ', ...runs.flatMap((run, i) => [i ? ', ' : '', named(run)]), '.'])
      }
    } else {
      const [before, after] = [liftTo(graph, details), liftAfter(graph, details)]
      if (before && before.metres < NEAR) out.push(before.metres < BESIDE ? t('Starts at the top of the {lift} lift.', { lift: before.lift.name ?? '' }) : t('Starts {distance} from the top of the {lift} lift.', { distance: metres(before.metres), lift: before.lift.name ?? '' }))
      if (after) out.push(after.metres < BESIDE ? t('Ends at the {lift} lift.', { lift: after.lift.name ?? '' }) : t('Then it’s {distance} to the {lift} lift.', { distance: metres(after.metres), lift: after.lift.name ?? '' }))
      // A graded run's summary already says so, where it matters.
      if (steepest.slope > FLAT && !edge.difficulty) out.push(t('Faces {way}.', { way: t(COMPASS[Math.round(facing / 45) % 8]!) }))
    }
    const beside = pack.places.filter(({ kind, at }) => (kind === 'restaurant' || kind === 'toilets') && parts.some((part) => nearestOnPath(at, part.path)!.distance < BESIDE))
    if (beside.length) out.push(t('On the way: {places}.', { places: [...new Set(beside.map((place) => place.name))].join(', ') }))
    if (branches) out.push(t('It splits, so these figures are for its longest way down.'))
    return out
  }

  /** A run's name after its colour's dot, kept together on one line. */
  const named = (run: Edge) => {
    const name = document.createElement('span')
    name.className = 'named'
    name.append(sign({ ...run, kind: run.kind }), run.name ?? describeLine(run))
    name.setAttribute('aria-label', `${run.name ?? describeLine(run)}, ${run.difficulty ? colourName(run.difficulty) : t('ungraded')}`)
    return name
  }

  const draw = () => {
    if (!open) return
    const { edge, length, rise, seconds, steepest, samples } = open
    const lift = edge.kind === 'lift'
    const style = edge.name ? pack.liftStyles[edge.name] : undefined
    // A run's colour is its mark, not words.
    const kind = !lift ? (edge.difficulty ? t('Run') : t('connecting path')) : t(style ? LIFT_NAMES[style.type] : 'lift')
    byId('line-title').textContent = edge.name ?? (lift ? t('Unnamed {run}', { run: kind }) : lineName(edge))
    byId('line-kind').replaceChildren(sign({ ...edge, kind: edge.kind }), kind[0]!.toUpperCase() + kind.slice(1))
    byId('line-figures').replaceChildren(
      ...[
        [t('Length'), metres(length)],
        [t(rise > 0 ? 'Climb' : 'Drop'), `${number(Math.round(Math.abs(rise)))}\u00a0m`],
        // A lift's cable says nothing about how steep the skiing is.
        ...(lift ? [] : [[t('Steepest'), percent(steepest.slope)]]),
        [t(lift ? 'Ride' : 'Time'), `${Math.max(1, Math.round(seconds / 60))}\u00a0min`],
      ].map(([name, value]) => {
        const item = document.createElement('div')
        const [term, figure] = [document.createElement('dt'), document.createElement('dd')]
        term.textContent = name!
        figure.textContent = value!
        item.append(term, figure)
        return item
      }),
    )
    const summary = byId('line-summary')
    summary.hidden = lift || !edge.difficulty
    summary.textContent = summary.hidden ? '' : summariseRun(open).map(phrase).join(' ')
    byId('line-facts').replaceChildren(
      ...facts(open).map((text) => {
        const line = document.createElement('li')
        if (typeof text === 'string') line.textContent = text
        else line.append(...text)
        return line
      }),
    )
    const way = route.estimate(destination(open))
    const on = progress(graph, open, here.spot()) !== null
    byId('line-way').textContent = on && !way.harder ? way.text.replace(' away', ' to get back to its start') : way.text
    // Always Directions: if the way there needs a harder run, it asks first.
    byId('line-go').textContent = t('Directions')
    byId('line-go').hidden = way.route === false
    drawStar()

    const tall = chart.clientHeight || HEIGHT
    const width = Math.max(200, chart.clientWidth)
    const heights = samples.map((each) => each.ele)
    const [low, high] = [Math.min(...heights), Math.max(...heights)]
    // The same scale for every run, so that a steep one looks steep and a gentle one looks gentle.
    // Only the steepest are squeezed to fit.
    const across = (width - 2 * EDGE) / length
    const up = Math.min(across * SAME_SCALE, (tall - 2 * EDGE) / Math.max(1, high - low))
    const x = (along: number) => EDGE + along * across
    const y = (ele: number) => tall - EDGE - (ele - low) * up
    const line = (from: number, to: number) =>
      samples.filter(({ along }) => along >= from && along <= to).map(({ along, ele }, i) => `${i ? 'L' : 'M'}${x(along).toFixed(1)} ${y(ele).toFixed(1)}`).join('')
    const colour = lift ? LIFT_COLOUR : edge.difficulty ? COLOURS[edge.difficulty] : UNGRADED
    const whole = line(0, length)
    const dot = (along: number, name: string) => {
      const at = samples.reduce((a, b) => (Math.abs(b.along - along) < Math.abs(a.along - along) ? b : a))
      return `<circle class="${name}" cx="${x(at.along)}" cy="${y(at.ele)}" r="7"/>`
    }
    const away = progress(graph, open, here.spot())
    const picked = chosen === null ? null : samples[chosen]!
    chart.innerHTML = `<svg viewBox="0 0 ${width} ${tall}" aria-hidden="true" style="--run: ${colour}">
      <path class="ground" d="${whole}L${x(length)} ${tall}L${x(0)} ${tall}Z"/>
      <path class="slope" d="${whole}"/>
      ${lift || steepest.slope < FLAT ? '' : `<path class="slope steep" d="${line(steepest.from, steepest.to)}"/>`}
      ${away === null ? '' : dot(away, 'skier')}
      ${picked ? `<path class="cursor" d="M${x(picked.along)} 0V${tall}"/>${dot(picked.along, 'picked')}` : ''}
    </svg>`
    byId('line-start').textContent = height(samples[0]!.ele)
    byId('line-end').textContent = height(samples.at(-1)!.ele)
    byId('line-read').textContent = picked
      ? lift ? height(picked.ele) : t('{height}, {percent} steep', { height: height(picked.ele), percent: percent(slopeAt(samples, chosen!).slope) })
      : t('Slide along the chart')
    // The same, for the phone's own panel to draw (core/card.ts).
    const chartData: Chart = {
      points: samples.map(({ along, ele }) => [Math.round(along), Math.round(ele)]),
      floor: low,
      ceiling: low + (tall - 2 * EDGE) / up,
      colour,
      ...(!lift && steepest.slope >= FLAT && { steep: [steepest.from, steepest.to] as [number, number] }),
      ...(away !== null && { skier: away }),
      ...(chosen !== null && { picked: chosen }),
      start: byId('line-start').textContent!,
      end: byId('line-end').textContent!,
      read: byId('line-read').textContent!,
    }
    chart.dataset['chart'] = JSON.stringify(chartData)
    chart.setAttribute('aria-valuemax', String(samples.length - 1))
    chart.setAttribute('aria-valuenow', String(chosen ?? 0))
    chart.setAttribute('aria-valuetext', byId('line-read').textContent!)
  }

  const pick = (index: number | null) => {
    if (!open) return
    chosen = index === null ? null : Math.max(0, Math.min(open.samples.length - 1, index))
    views.showSpot(chosen === null ? null : open.samples[chosen]!.at)
    draw()
  }

  /** Fits it between the top of the screen and the card. */
  const fit = () => {
    if (open && mode() === 'line') views.frame(open.parts.map((part) => part.path), { ...freeSpace(), top: 40 })
  }

  byId('here-open').addEventListener('click', () => {
    const edge = here.line()
    if (edge) show(edge)
  })

  const show = (edge: Edge, again = false) => {
    if (mode() === 'browse' && !again) goBack = views.remember()
    open = lineDetails(graph, edge)
    chosen = null
    setMode('line')
    here.yield(true)
    views.showPath([])
    views.showSpot(null)
    views.showRoute(open.parts.map(({ kind, name, difficulty, path }) => ({ kind, name, difficulty, path })))
    byId('line-body').scrollTop = 0
    draw()
    fit()
    // Lifts carry people up whatever the light. The sun is worked out once the map has set off, not while it starts.
    sun.showRun(null)
    if (edge.kind === 'run') {
      const shown = open
      setTimeout(() => open === shown && sun.showRun(shown.samples.map((sample) => sample.at)), SUN_AFTER)
    }
  }

  const close = () => {
    open = null
    sun.showRun(null)
    views.showSpot(null)
    views.showRoute()
    setMode('browse')
    here.yield(false)
    if (goBack()) follow()
  }

  // A long press or a pin link takes over the screen.
  onMode((next) => {
    if (!open || next === 'line' || next === 'browse') return
    open = null
    sun.showRun(null)
    views.showSpot(null)
    if (next !== 'preview') views.showRoute()
  })

  const goingTo = destinations(pack)
  /** A restaurant or toilets the finger landed on, if their dots are showing. */
  const placeAt = (at: LatLon, reach: number) => {
    // Only the app's own map draws them.
    if (views.main.container.id !== 'piste-map' || !(byId('places-switch') as HTMLInputElement).checked) return null
    const near = pack.places
      .filter(({ kind }) => kind === 'restaurant' || kind === 'toilets')
      .map((place) => ({ place, metres: distance(place.at, at) }))
      .filter(({ metres }) => metres <= reach * 1.2)
      .sort((a, b) => a.metres - b.metres)[0]
    return near ? (goingTo.find(({ kind, name }) => kind === near.place.kind && name === near.place.name) ?? null) : null
  }

  views.onTap(({ at, reach }) => {
    if (mode() !== 'browse' && mode() !== 'line') return
    // A tap on a restaurant or toilets offers the way there, as choosing it from the list would.
    const place = placeAt(at, reach)
    if (place) {
      if (open) close()
      if (!route.preview(place, route.estimate(place).harder)) return
    }
    const edge = lineAt(graph, at, reach)
    if (edge) show(edge)
    else if (mode() === 'line') close()
  })
  byId('line-close').addEventListener('click', close)
  // Only named runs and lifts can be found again in "Where to?".
  const starKey = () => (open?.edge.name ? `${destination(open).kind}:${destination(open).name}` : null)
  const drawStar = starButton(byId('line-favourite'), favourites, starKey)
  byId('line-go').addEventListener('click', () => {
    if (!open) return
    const { edge } = open
    const to = destination(open)
    const way = route.estimate(to)
    const go = () =>
      route.preview(to, way.harder, (how) => {
        if (how === 'back') show(edge, true)
      })
    if (!way.harder && !way.warns) return go()
    void ask({ title: t('Go with a harder run?'), message: way.why ?? way.text, yes: t('Show the way'), no: t('Cancel') }).then((yes) => {
      if (yes) go()
    })
  })

  const slide = (event: PointerEvent) => {
    if (!open) return
    const { left, width } = chart.getBoundingClientRect()
    const share = (event.clientX - left - EDGE) / (width - 2 * EDGE)
    pick(Math.round(share * (open.samples.length - 1)))
  }
  // The whole box around the chart takes the finger, so a slide that starts a little off it still works.
  const pad = chart.parentElement!
  pad.addEventListener('pointerdown', (event) => {
    pad.setPointerCapture(event.pointerId)
    slide(event)
  })
  pad.addEventListener('pointermove', (event) => {
    if (event.pointerType === 'mouse' || pad.hasPointerCapture(event.pointerId)) slide(event)
  })
  // Slid along in the phone's own panel.
  chart.addEventListener('cardchange', (event) => pick((event as CustomEvent<number>).detail))
  chart.addEventListener('keydown', (event) => {
    const step = { ArrowRight: 1, ArrowLeft: -1, ArrowUp: 1, ArrowDown: -1 }[event.key]
    if (!step) return
    event.preventDefault()
    pick((chosen ?? 0) + step)
  })
  for (const box of document.querySelectorAll('input.glove')) {
    box.addEventListener('change', () => requestAnimationFrame(() => (draw(), fit())))
  }

  let last: Spot | null = null
  return {
    fit,
    /** Call with each position, as they may be on the run being shown. */
    /** Call when lifts open or close, as one may be on the card. */
    redraw: () => draw(),
    /** Opens a run's or lift's card, by its name. */
    showNamed(kind: 'run' | 'lift', name: string) {
      const edge = graph.edges.find((each) => each.kind === kind && each.name === name)
      if (edge) show(edge)
    },
    onFix() {
      const spot = here.spot()
      if (open && (spot || last)) draw()
      last = spot
    },
  }
}
