import { distance, insideBox } from '../core/geo.ts'
import { en, t } from './i18n.ts'
import { nearestRuns } from '../core/locate.ts'
import { pinChoices, type PinChoice } from '../core/pin.ts'
import { pinHash, readPin, tidyName } from '../core/pin-link.ts'
import type { Destination } from '../core/places.ts'
import { signName } from '../core/signs.ts'
import type { ResortPack } from '../core/resort.ts'
import type { Fix, LatLon } from '../core/types.ts'
import { byId, freeSpace, makeButton, sharedLink } from './dom.ts'
import type { Here } from './here.ts'
import { mode, setMode } from './mode.ts'
import { popOut } from './popout.ts'
import type { Platform } from './platform/types.ts'
import type { RouteGuide } from './route.ts'
import { load } from './saved.ts'
import type { Pointed } from './views/map-view.ts'
import type { Switcher } from './views/switcher.ts'
import { lineName, metres } from './words.ts'

/** A pin within this of a run moves onto it. Metres. */
const ON_THE_RUN = 50
/** Saved and shared pins were put in exactly the right place already. Metres. */
const EXACT = 10
/** Closer than this, they are already at the pin. Metres. */
const HERE = 30
const UNNAMED = en('your pin')
/** A pin saved under this name is where the house button leads. */
const HOME = en('Home')
const isHome = (name: string | null) => name?.toLowerCase() === HOME.toLowerCase()
/** Any run this close to home will do to get there. Metres. */
const HOME_REACH = 500

const PIN_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 22s7-7.5 7-13a7 7 0 0 0-14 0c0 5.5 7 13 7 13z" /><circle cx="12" cy="9" r="2.3" /></svg>'

export interface SavedPin {
  name: string
  at: LatLon
}
const isPins = (value: unknown): value is SavedPin[] =>
  Array.isArray(value) && value.every((pin) => typeof pin?.name === 'string' && Number.isFinite(pin.at?.lat) && Number.isFinite(pin.at?.lon))

const describe = (choice: PinChoice) =>
  choice.end ? t(choice.end === 'top' ? 'Top of {line}' : 'Bottom of {line}', { line: lineName(choice) }) : lineName(choice)

export type Pins = Awaited<ReturnType<typeof setUpPins>>

interface Surroundings {
  platform: Platform
  pack: ResortPack
  views: Switcher
  here: Here
  route: RouteGuide
  /** Stops the map following the skier. */
  release: () => void
  say: (text: string, symbol?: string) => void
}

/** Pins: dropping them, choosing what they mean, keeping them and sharing them. */
export async function setUpPins({ platform, pack, views, here, route, release, say }: Surroundings) {
  const naming = byId('naming') as HTMLDialogElement
  const nameBox = byId('pin-name') as HTMLInputElement
  const saved = await load<SavedPin[]>(platform, `pins-${pack.id}`, [], isPins)
  let onChange = () => {}
  let fix: Fix | null = null
  /** The pin being placed is for home. */
  let forHome = false

  /** `friend` and `word` are for a friend's place: who, and how fresh it is, such as Live. Their own dot marks it. */
  let pin: { name: string | null; dropped: LatLon; choices: PinChoice[]; chosen: number; friend?: string; word?: string } | null = null

  const choice = () => pin!.choices[pin!.chosen]
  /** On the run if it is close to one, and otherwise exactly where it was put. */
  const place = (): LatLon => {
    const on = choice()
    return on && on.away <= ON_THE_RUN ? { lat: on.at.lat, lon: on.at.lon } : pin!.dropped
  }
  const destination = (): Destination | null => {
    // A restaurant or the like, shared by name: as near a run as it needs to be when picked from the list.
    const known = [...pack.places, ...(pack.signs ?? []).map((sign) => ({ name: signName(sign), at: sign.at }))]
    if (known.some(({ name, at }) => name === pin!.name && distance(at, place()) < HERE))
      return { kind: 'pin', name: pin!.name!, difficulty: null, goals: nearestRuns(pack.graph, place(), HOME_REACH) }
    const on = choice()
    if (!on) return null
    if (isHome(pin!.name)) return { kind: 'pin', name: t(HOME), difficulty: null, goals: nearestRuns(pack.graph, place(), HOME_REACH) }
    const snapped = on.away <= ON_THE_RUN
    return { kind: 'pin', name: pin!.name ?? t(UNNAMED), difficulty: null, goals: snapped ? on.goals.map((goal) => ({ ...goal, away: 0 })) : on.goals }
  }

  const draw = () => {
    here.yield(mode() !== 'browse')
    if (!pin || mode() !== 'pin') return
    const on = choice()
    const to = destination()
    byId('pin-title').textContent = pin.name ?? (on ? (on.away <= ON_THE_RUN ? describe(on) : t('{distance} from {line}', { distance: metres(on.away), line: describe(on) })) : t('Not near a run'))
    byId('pin-choices').hidden = pin.choices.length < 2
    byId('pin-choices').replaceChildren(
      ...(pin.choices.length < 2 ? [] : pin.choices).map((each, i) => {
        const button = makeButton('chip', describe(each))
        button.setAttribute('aria-pressed', String(i === pin!.chosen))
        button.addEventListener('click', () => {
          pin!.chosen = i
          views.showPin(place())
          draw()
        })
        return button
      }),
    )
    const there = fix !== null && distance(fix, place()) < HERE
    const way = to && route.estimate(to)
    // Always Directions: if the way there needs a harder run, it asks first.
    byId('pin-go').textContent = t('Directions')
    const word = pin.word ? `${pin.word} · ` : ''
    byId('pin-note').textContent = word + (there ? t('You’re here') : way ? way.text : t('There’s no run close enough to guide you to. This app can’t guide you off the pistes.'))
    byId('pin-go').hidden = !to || there
    byId('pin-save').hidden = !to || pin.friend !== undefined
    // Where a friend is stays in the group.
    byId('pin-share').hidden = pin.friend !== undefined
  }

  const clear = () => {
    pin = null
    views.showPin(null)
    if (mode() === 'pin' || mode() === 'aim') setMode('browse')
    draw()
  }

  const put = ({ at, reach }: Pointed, name: string | null = null) => {
    route.dismiss()
    // The widest a finger can miss by matters when zoomed right out, but not so much that any run will do.
    const choices = pinChoices(pack.graph, at, Math.min(150, Math.max(EXACT, reach)))
    pin = { name, dropped: at, choices, chosen: 0 }
    setMode('pin')
    release()
    views.showPath([])
    views.showPin(place())
    draw()
  }

  /** Shows a pin from the list or a link, and moves the map to it. */
  const show = ({ name, at }: { name: string | null; at: LatLon }) => {
    put({ at, reach: EXACT }, name)
    // Its place is exact, so there is nothing to choose between.
    pin!.choices = pin!.choices.slice(0, 1)
    draw()
    views.frame([[place()]], freeSpace())
  }

  /** Shows a friend's place: on the map by their own dot, so without a pin over it. */
  const showFriend = (id: string, name: string, at: LatLon, word: string) => {
    show({ name, at })
    pin!.friend = id
    pin!.word = word
    views.showPin(null)
    draw()
  }
  /** Their place now. Nothing happens if something else is shown. */
  const moveFriend = (id: string, at: LatLon, word: string) => {
    if (!pin || pin.friend !== id) return
    pin.dropped = at
    pin.word = word
    pin.choices = pinChoices(pack.graph, at, EXACT).slice(0, 1)
    pin.chosen = 0
    draw()
  }

  const keep = async (typed: string) => {
    const name = tidyName(typed)
    if (!name || !pin) return
    naming.close()
    const others = saved.get().filter((each) => each.name.toLowerCase() !== name.toLowerCase())
    const moved = others.length < saved.get().length
    const at = place()
    pin.name = name
    const kept = await saved.set([...others, { name, at }])
    onChange()
    drawHome()
    draw()
    say(
      !kept ? t('This phone couldn’t save the pin.') : isHome(name) ? t('Home saved. Tap “Home” to find your way back.') : moved ? t('{name} moved here.', { name }) : t('{name} saved. Find it under “Where to?”.', { name }),
      !kept ? 'exclamationmark.triangle.fill' : isHome(name) ? 'house.fill' : 'checkmark.circle.fill',
    )
  }

  /** Opens a pin from a link, or says why not. */
  const open = (text: string): string | null => {
    const linked = readPin(text)
    if (!linked) return t('That isn’t a pin link.')
    if (linked.resort !== pack.id || !insideBox(linked.at, pack.bbox)) return t('That pin isn’t in {resort}.', { resort: pack.name })
    show(linked)
    return null
  }

  views.onPoint((place_) => {
    // On the way somewhere, a stray press changes nothing, and a dragged pin goes back.
    if (mode() === 'navigate') return pin && views.showPin(place())
    put(place_)
    views.reveal(place(), freeSpace())
  })
  const home = () => saved.get().find((each) => isHome(each.name)) ?? null
  /** The way to the pin. `oneTap` came straight from the map, so backing out goes straight back there. */
  const directions = (harder: boolean, oneTap = false) => {
    const to = pin && destination()
    if (!to) return
    const problem = route.preview(to, harder ? route.estimate(to).harder : null, (how) => {
      if (how === 'ended' || oneTap) return clear()
      setMode('pin')
      views.showPath([])
      draw()
    })
    if (problem) byId('pin-note').textContent = problem.text
    else draw()
  }
  /** Asks before a way home with a harder run; `leave` puts away whatever it was chosen from, once they agree. */
  const goHome = async (leave: () => void = () => {}) => {
    const to = home()
    if (!to) return
    // The pin's card says so if they are there.
    const there = fix !== null && distance(fix, to.at) < HERE
    const way = there ? null : route.estimate({ kind: 'pin', name: t(HOME), difficulty: null, goals: nearestRuns(pack.graph, to.at, HOME_REACH) })
    if (way?.warns && !(await platform.ask({ title: t('Go with a harder run?'), message: way.why!, yes: t('Show the way'), no: t('Cancel') }))) return
    leave()
    show(to)
    if (!there) directions(false, true)
  }
  const drawHome = () => byId('home').setAttribute('aria-label', t(home() ? 'Home: take me there' : 'Home: set where you’re staying'))
  drawHome()
  byId('home').addEventListener('click', () => (home() ? void goHome() : aim(true)))
  byId('pin-go').addEventListener('click', () => {
    const to = pin && destination()
    const way = to ? route.estimate(to) : null
    if (!way?.harder && !way?.warns) return directions(true)
    void platform
      .ask({ title: t('Go with a harder run?'), message: way.why ?? way.text, yes: t('Show the way'), no: t('Cancel') })
      .then((yes) => yes && directions(true))
  })
  byId('pin-close').addEventListener('click', clear)
  byId('pin-save').addEventListener('click', () => {
    nameBox.value = pin?.name ?? ''
    naming.showModal()
  })
  byId('naming-form').addEventListener('submit', (event) => {
    event.preventDefault()
    void keep(nameBox.value)
  })
  byId('naming-close').addEventListener('click', () => naming.close())
  for (const button of byId('name-ideas').querySelectorAll('button')) button.addEventListener('click', () => void keep(button.textContent))
  const share = async (called: string | null, at: LatLon) => {
    // Their home isn't the home of whoever gets the link.
    const name = isHome(called) ? null : called
    const link = sharedLink(pinHash({ resort: pack.id, name, at }))
    const shared = await platform.share.url(name ?? t('Meet me here'), link)
    if (shared.ok) return
    const copied = (await platform.share.copy(link)).ok
    say(t(copied ? 'Link copied. Paste it into a message.' : 'This phone couldn’t share the pin.'), copied ? 'link' : 'exclamationmark.triangle.fill')
  }
  byId('pin-share').addEventListener('click', () => pin && void share(pin.name, place()))

  const aim = (home = false) => {
    clear()
    forHome = home
    byId('aim-title').textContent = t(home ? 'Move the map until the pin is where you’re staying' : 'Move the map under the pin')
    byId('aim-set').textContent = t(home ? 'Set home' : 'Set pin')
    route.dismiss()
    setMode('aim')
    release()
    draw()
  }
  // The Pin button opens their pins, nearest the button the newest, with Drop a pin at the bottom.
  const pinsPop = byId('pins-pop')
  const popped = popOut(byId('drop'), pinsPop, () => {
    const list = saved.get().filter((each) => !isHome(each.name))
    byId('pins-list').replaceChildren(
      ...list.map((each) => {
        const button = document.createElement('button')
        button.type = 'button'
        const mark = document.createElement('span')
        mark.className = 'mark'
        mark.innerHTML = PIN_ICON
        button.append(mark, each.name)
        button.addEventListener('click', () => {
          button.setAttribute('aria-pressed', 'true')
          show(each)
          popped.glideAway(200)
        })
        return button
      }),
    )
  })
  byId('drop-pin').addEventListener('click', () => {
    popped.glideAway(0)
    aim()
  })
  byId('aim-set').addEventListener('click', () => {
    put(views.main.middle())
    // Too far from any run, it can't be reached, and the card says so.
    if (forHome && destination()) void keep(HOME)
  })
  byId('aim-close').addEventListener('click', clear)

  return {
    aim,
    show,
    open,
    clear,
    home,
    goHome,
    saved: saved.get,
    /** A saved pin as one end of a route, from the runs near it. */
    destinationOf: ({ name, at }: SavedPin): Destination => ({ kind: 'pin', name, difficulty: null, goals: nearestRuns(pack.graph, at, HOME_REACH) }),
    share,
    showFriend,
    moveFriend,
    /** The friend whose place is shown, or on the way to, if any. */
    friend: () => pin?.friend ?? null,
    remove(name: string) {
      void saved.set(saved.get().filter((each) => each.name !== name))
      onChange()
      drawHome()
    },
    onChange: (listener: () => void) => void (onChange = listener),
    /** Call with each position, as the time to the pin changes. */
    onFix(next: Fix | null) {
      fix = next
      draw()
    },
  }
}
