import type { Destination } from '../core/places.ts'
import type { LatLon } from '../core/types.ts'
import type { Pins } from './pins.ts'
import type { SheetRow } from './platform/types.ts'
import { t } from './i18n.ts'
import { swipeable } from './swipe.ts'

const byId = (id: string) => document.getElementById(id)!

export interface Starred {
  to: Destination
  row: SheetRow
  /** Goes there, calling `leave` once it is sure to; or says why it can't. */
  go: (leave: () => void) => Promise<string | null>
}

interface Actions {
  /** Opens a run's or a lift's card. */
  openLine: (kind: 'run' | 'lift', name: string) => void
  unstar: (to: Destination) => void
  /** Where a favourite is, for sharing it. */
  where: (to: Destination) => LatLon | null
  say: (text: string, symbol?: string) => void
}

/** "Saved", from the menu, as Apple Maps' Places: their favourites, then home and their pins. */
export function setUpSaved(favourites: () => Starred[], pins: Pins, { openLine, unstar, where, say }: Actions) {
  const card = byId('saved-card') as HTMLDialogElement
  const menuRow = byId('open-saved')

  /** The sheet fades into what was chosen, rather than sliding away. */
  const leave = () => {
    card.dataset['leave'] = 'fade'
    card.close()
  }

  const row = (title: string, detail: string | undefined, colour: string, symbol: string | undefined, go: (leave: () => void) => void, share: () => void, remove: () => void) => {
    const button = document.createElement('button')
    button.type = 'button'
    button.className = 'line'
    button.dataset['colour'] = colour
    button.style.setProperty('--mark', colour)
    if (symbol) button.dataset['symbol'] = symbol
    const [name, small] = [document.createElement('b'), document.createElement('small')]
    name.textContent = title
    small.textContent = detail ?? ''
    button.append(name, small)
    button.addEventListener('click', () => go(leave))
    // Behind the line, as in Mail: slid right to share it, left to remove it. The phone's own list draws
    // these itself (core/card.ts, CardPanelPlugin.swift).
    const behind = (what: 'share' | 'remove', act: () => void) => {
      const action = document.createElement('button')
      action.type = 'button'
      action.dataset['swipe'] = what
      action.textContent = t(what === 'share' ? 'Share' : 'Remove')
      action.setAttribute('aria-label', what === 'share' ? t('Share {name}', { name: title }) : t('Remove {name}', { name: title }))
      action.addEventListener('click', act)
      return action
    }
    const whole = document.createElement('div')
    whole.className = 'swipe'
    const [left, right] = [
      behind('share', share),
      behind('remove', () => {
        remove()
        // Only this line goes: the others stay as they are, for the phone's list to close up around it.
        whole.remove()
        titles()
      }),
    ]
    whole.append(button, left, right)
    swipeable(button, left, right)
    return whole
  }

  /** Which headings show, by what is listed. */
  const titles = () => {
    const [stars, places] = [byId('saved-favourites').childElementCount, byId('saved-pins-list').childElementCount]
    byId('saved-favourites-title').hidden = stars === 0
    byId('saved-none').hidden = stars > 0
    byId('saved-pins-title').hidden = places === 0
  }

  const draw = () => {
    // A run or lift opens its card; anywhere else, the way there.
    const stars = favourites().map(({ to, row: { title, detail, colour, symbol }, go }) =>
      row(title, detail, colour, symbol, to.kind === 'run' || to.kind === 'lift' ? (away) => (away(), openLine(to.kind as 'run' | 'lift', to.name)) : async (away) => {
              const trouble = await go(away)
              if (trouble === null) return
              away()
              say(trouble, 'exclamationmark.triangle.fill')
            },
        () => {
          const at = where(to)
          if (at) void pins.share(to.name, at)
        },
        () => unstar(to),
      ),
    )
    byId('saved-favourites').replaceChildren(...stars)

    const home = pins.home()
    const places = [
      ...(home ? [row(t('Home'), t('Take me home'), '#0a84ff', 'house.fill', (away) => void pins.goHome(away), () => void pins.share(home.name, home.at), () => pins.remove(home.name))] : []),
      ...pins.saved().filter((pin) => pin !== home).map((pin) => row(pin.name, t('Pin'), '#d6246e', 'mappin', (away) => (away(), pins.show(pin)), () => void pins.share(pin.name, pin.at), () => pins.remove(pin.name))),
    ]
    byId('saved-pins-list').replaceChildren(...places)
    titles()
  }

  menuRow.addEventListener('click', () => {
    draw()
    ;(byId('about') as HTMLDialogElement).close()
    card.showModal()
  })
}
