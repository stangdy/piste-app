import type { Destination } from '../core/places.ts'
import type { Pins } from './pins.ts'
import type { SheetRow } from './platform/types.ts'
import { t } from './i18n.ts'

const byId = (id: string) => document.getElementById(id)!

interface Starred {
  to: Destination
  row: SheetRow
  go: () => void
}

/** "Saved", from the menu, as Apple Maps' Places: their favourites, then home and their pins. */
export function setUpSaved(favourites: () => Starred[], pins: Pins, openLine: (kind: 'run' | 'lift', name: string) => void) {
  const card = byId('saved-card') as HTMLDialogElement
  const menuRow = byId('open-saved')

  const row = (title: string, detail: string | undefined, colour: string, symbol: string | undefined, go: () => void) => {
    const button = document.createElement('button')
    button.type = 'button'
    button.dataset['colour'] = colour
    button.style.setProperty('--mark', colour)
    if (symbol) button.dataset['symbol'] = symbol
    const [name, small] = [document.createElement('b'), document.createElement('small')]
    name.textContent = title
    small.textContent = detail ?? ''
    button.append(name, small)
    button.addEventListener('click', () => {
      // The sheet fades into what was chosen, rather than sliding away.
      card.dataset['leave'] = 'fade'
      card.close()
      go()
    })
    return button
  }

  const draw = () => {
    // A run or lift opens its card; anywhere else, the way there.
    const stars = favourites().map(({ to, row: { title, detail, colour, symbol }, go }) =>
      row(title, detail, colour, symbol, to.kind === 'run' || to.kind === 'lift' ? () => openLine(to.kind as 'run' | 'lift', to.name) : go),
    )
    byId('saved-favourites').replaceChildren(...stars)
    byId('saved-favourites-title').hidden = stars.length === 0
    byId('saved-none').hidden = stars.length > 0

    const home = pins.home()
    const places = [
      ...(home ? [row(t('Home'), t('Take me home'), '#0a84ff', 'house.fill', () => pins.goHome())] : []),
      ...pins.saved().map((pin) => row(pin.name, t('Pin'), '#d6246e', 'mappin', () => pins.show(pin))),
    ]
    byId('saved-pins-list').replaceChildren(...places)
    byId('saved-pins-title').hidden = places.length === 0
  }

  menuRow.addEventListener('click', () => {
    draw()
    ;(byId('about') as HTMLDialogElement).close()
    card.showModal()
  })
}
