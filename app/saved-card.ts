import type { Pins } from './pins.ts'
import type { Favourites } from './favourites.ts'
import type { ResortPack } from '../core/resort.ts'
import { COLOURS, LIFT_COLOUR, UNGRADED } from './views/layers.ts'
import { t } from './i18n.ts'

const byId = (id: string) => document.getElementById(id)!

/** "Saved", from the menu, as Apple Maps' Places: their favourite runs and lifts, then their pins. */
export function setUpSaved(pack: ResortPack, favourites: Favourites, pins: Pins, openLine: (kind: 'run' | 'lift', name: string) => void) {
  const card = byId('saved-card') as HTMLDialogElement
  const menuRow = byId('open-saved')

  const row = (title: string, detail: string, colour: string, symbol: string, go: () => void) => {
    const button = document.createElement('button')
    button.type = 'button'
    button.dataset['colour'] = colour
    button.style.setProperty('--mark', colour)
    button.dataset['symbol'] = symbol
    const [name, small] = [document.createElement('b'), document.createElement('small')]
    name.textContent = title
    small.textContent = detail
    button.append(name, small)
    button.addEventListener('click', () => {
      card.dataset['leave'] = 'fade'
      card.close()
      go()
    })
    return button
  }

  const draw = () => {
    const stars = favourites.keys().flatMap((key) => {
      const [kind, ...rest] = key.split(':')
      const name = rest.join(':')
      const edge = pack.graph.edges.find((each) => each.kind === kind && each.name === name)
      if (!edge || (kind !== 'run' && kind !== 'lift')) return []
      const colour = kind === 'lift' ? LIFT_COLOUR : edge.difficulty ? COLOURS[edge.difficulty] : UNGRADED
      return [row(name, t(kind === 'lift' ? 'Lift' : 'Run'), colour, kind === 'lift' ? 'cablecar.fill' : 'figure.skiing.downhill', () => openLine(kind, name))]
    })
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
