import { destinations, type Destination } from '../core/places.ts'
import type { ResortPack } from '../core/resort.ts'
import { byId, makeButton } from './dom.ts'
import type { Pins } from './pins.ts'
import type { RouteGuide } from './route.ts'
import { sign } from './words.ts'

const GROUPS: [title: string, kinds: Destination['kind'][]][] = [
  ['Lifts', ['lift']],
  ['Runs', ['run']],
  ['Food and drink', ['restaurant']],
  ['Car parks', ['parking']],
  ['Villages and passes', ['settlement', 'col', 'peak']],
]

/** "Where to?": everywhere the app can guide people to. */
export function setUpPicker(pack: ResortPack, route: RouteGuide, pins: Pins) {
  const picker = byId('picker') as HTMLDialogElement
  const problem = byId('picker-problem')
  const pasted = byId('pasted') as HTMLInputElement

  const explain = (text: string | null) => {
    problem.hidden = text === null
    problem.textContent = text
    if (text) problem.scrollIntoView({ block: 'nearest' })
  }
  const choose = (to: Destination) => {
    const trouble = route.preview(to)
    explain(trouble)
    if (trouble) return
    pins.clear()
    picker.close()
  }

  const drawPins = () => {
    byId('saved-pins').hidden = pins.saved().length === 0
    byId('saved-list').replaceChildren(
      ...pins.saved().map((pin) => {
        const row = document.createElement('div')
        row.className = 'saved'
        const go = makeButton('choice', pin.name)
        go.addEventListener('click', () => {
          picker.close()
          pins.show(pin)
        })
        const remove = makeButton('choice', 'Remove')
        remove.setAttribute('aria-label', `Remove ${pin.name}`)
        remove.addEventListener('click', () => {
          // Asks once more, as there is no way to undo it.
          if (remove.dataset['sure'] === undefined) {
            remove.dataset['sure'] = ''
            remove.textContent = 'Sure?'
            remove.setAttribute('aria-label', `Yes, remove ${pin.name}`)
          } else pins.remove(pin.name)
        })
        row.append(go, remove)
        return row
      }),
    )
  }
  pins.onChange(drawPins)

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
          const button = makeButton('choice', ...(to.kind === 'lift' || to.kind === 'run' ? [sign({ ...to, kind: to.kind })] : []), to.name)
          button.addEventListener('click', () => choose(to))
          return button
        }),
      )
      return [section]
    }),
  )

  byId('go').addEventListener('click', () => {
    explain(null)
    drawPins()
    picker.showModal()
  })
  byId('picker-drop').addEventListener('click', () => {
    picker.close()
    pins.aim()
  })
  byId('paste-form').addEventListener('submit', (event) => {
    event.preventDefault()
    const trouble = pins.open(pasted.value)
    explain(trouble)
    if (trouble) return
    pasted.value = ''
    picker.close()
  })
}
