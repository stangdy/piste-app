import { distance, insideBox } from '../core/geo.ts'
import { pinChoices, type PinChoice } from '../core/pin.ts'
import { pinHash, readPin, tidyName } from '../core/pin-link.ts'
import type { Destination } from '../core/places.ts'
import type { ResortPack } from '../core/resort.ts'
import type { Fix, LatLon } from '../core/types.ts'
import { byId, freeSpace, makeButton } from './dom.ts'
import type { Here } from './here.ts'
import { mode, setMode } from './mode.ts'
import type { Platform } from './platform/types.ts'
import type { RouteGuide } from './route.ts'
import { load } from './saved.ts'
import type { Pointed } from './views/map-view.ts'
import type { Switcher } from './views/switcher.ts'
import { describeLine, metres } from './words.ts'

/** A pin within this of a run moves onto it. Metres. */
const ON_THE_RUN = 50
/** Saved and shared pins were put in exactly the right place already. Metres. */
const EXACT = 10
/** Closer than this, they are already at the pin. Metres. */
const HERE = 30
const UNNAMED = 'your pin'

export interface SavedPin {
  name: string
  at: LatLon
}
const isPins = (value: unknown): value is SavedPin[] =>
  Array.isArray(value) && value.every((pin) => typeof pin?.name === 'string' && Number.isFinite(pin.at?.lat) && Number.isFinite(pin.at?.lon))

const describe = (choice: PinChoice) =>
  choice.end ? `${choice.end === 'top' ? 'Top' : 'Bottom'} of ${describeLine(choice)}` : describeLine(choice)

export type Pins = Awaited<ReturnType<typeof setUpPins>>

interface Surroundings {
  platform: Platform
  pack: ResortPack
  views: Switcher
  here: Here
  route: RouteGuide
  /** Stops the map following the skier. */
  release: () => void
  say: (text: string) => void
}

/** Pins: dropping them, choosing what they mean, keeping them and sharing them. */
export async function setUpPins({ platform, pack, views, here, route, release, say }: Surroundings) {
  const naming = byId('naming') as HTMLDialogElement
  const nameBox = byId('pin-name') as HTMLInputElement
  const saved = await load<SavedPin[]>(platform, `pins-${pack.id}`, [], isPins)
  let onChange = () => {}
  let fix: Fix | null = null

  let pin: { name: string | null; dropped: LatLon; choices: PinChoice[]; chosen: number } | null = null

  const choice = () => pin!.choices[pin!.chosen]
  /** On the run if it is close to one, and otherwise exactly where it was put. */
  const place = (): LatLon => {
    const on = choice()
    return on && on.away <= ON_THE_RUN ? { lat: on.at.lat, lon: on.at.lon } : pin!.dropped
  }
  const destination = (): Destination | null => {
    const on = choice()
    if (!on) return null
    const snapped = on.away <= ON_THE_RUN
    return { kind: 'pin', name: pin!.name ?? UNNAMED, difficulty: null, goals: snapped ? on.goals.map((goal) => ({ ...goal, away: 0 })) : on.goals }
  }

  const draw = () => {
    here.yield(mode() !== 'browse')
    if (!pin || mode() !== 'pin') return
    const on = choice()
    const to = destination()
    byId('pin-title').textContent = pin.name ?? (on ? (on.away <= ON_THE_RUN ? describe(on) : `${metres(on.away)} from ${describe(on)}`) : 'Not near a run')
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
    byId('pin-go').textContent = way?.harder ? 'Show it anyway' : 'Directions'
    byId('pin-note').textContent = there ? 'You’re here' : way ? way.text : 'There’s no run close enough to guide you to. This app can’t guide you off the pistes.'
    byId('pin-go').hidden = !to || there
    byId('pin-save').hidden = !to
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
    draw()
    say(!kept ? 'This phone couldn’t save the pin.' : moved ? `${name} moved here.` : `${name} saved. Find it under “Where to?”.`)
  }

  /** Opens a pin from a link, or says why not. */
  const open = (text: string): string | null => {
    const linked = readPin(text)
    if (!linked) return 'That isn’t a pin link.'
    if (linked.resort !== pack.id || !insideBox(linked.at, pack.bbox)) return `That pin isn’t in ${pack.name}.`
    show(linked)
    return null
  }

  views.onPoint((place_) => {
    // On the way somewhere, a stray press changes nothing, and a dragged pin goes back.
    if (mode() === 'navigate') return pin && views.showPin(place())
    put(place_)
    views.reveal(place(), freeSpace())
  })
  byId('pin-go').addEventListener('click', () => {
    const to = pin && destination()
    if (!to) return
    const problem = route.preview(to, route.estimate(to).harder, (how) => {
      if (how === 'ended') return clear()
      setMode('pin')
      views.showPath([])
      draw()
    })
    if (problem) byId('pin-note').textContent = problem.text
    else draw()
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
  byId('pin-share').addEventListener('click', async () => {
    if (!pin) return
    const link = new URL(pinHash({ resort: pack.id, name: pin.name, at: place() }), location.href).href
    const shared = await platform.share.url(pin.name ?? 'Meet me here', link)
    if (shared.ok) return
    say((await platform.share.copy(link)).ok ? 'Link copied. Paste it into a message.' : 'This phone couldn’t share the pin.')
  })

  const aim = () => {
    clear()
    route.dismiss()
    setMode('aim')
    release()
    draw()
  }
  byId('drop').addEventListener('click', aim)
  byId('aim-set').addEventListener('click', () => put(views.main.middle()))
  byId('aim-close').addEventListener('click', clear)

  return {
    aim,
    show,
    open,
    clear,
    saved: saved.get,
    remove(name: string) {
      void saved.set(saved.get().filter((each) => each.name !== name))
      onChange()
    },
    onChange: (listener: () => void) => void (onChange = listener),
    /** Call with each position, as the time to the pin changes. */
    onFix(next: Fix | null) {
      fix = next
      draw()
    },
  }
}
