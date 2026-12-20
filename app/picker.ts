import { destinations, type Destination } from '../core/places.ts'
import type { Difficulty } from '../core/graph.ts'
import type { Place, ResortPack } from '../core/resort.ts'
import { byId, makeButton } from './dom.ts'
import type { Pins } from './pins.ts'
import type { RouteGuide } from './route.ts'
import { COLOUR_NAMES, sign } from './words.ts'

const GROUPS: [title: string, kinds: Destination['kind'][]][] = [
  ['Lifts', ['lift']],
  ['Runs', ['run']],
  ['Food and drink', ['restaurant']],
  ['Toilets', ['toilets']],
  ['Car parks', ['parking']],
  ['Villages and passes', ['settlement', 'col', 'peak']],
]

const NEAREST: [id: string, kind: Place['kind']][] = [['nearest-toilets', 'toilets'], ['nearest-restaurant', 'restaurant']]

/** "Where to?": everywhere the app can guide people to. */
export function setUpPicker(pack: ResortPack, route: RouteGuide, pins: Pins) {
  const picker = byId('picker') as HTMLDialogElement
  const problem = byId('picker-problem')
  const pasted = byId('pasted') as HTMLInputElement

  const anyway = byId('picker-anyway')
  let goAnyway = () => {}

  const explain = (text: string | null) => {
    byId('picker-trouble').hidden = text === null
    anyway.hidden = true
    problem.textContent = text
  }
  const choose = (to: Destination, limit: Difficulty | null = null) => {
    const trouble = route.preview(to, limit)
    explain(trouble?.text ?? null)
    if (trouble) {
      const { harder } = trouble
      anyway.hidden = harder === null
      if (harder) {
        anyway.textContent = `Show with a ${COLOUR_NAMES[harder]} run`
        goAnyway = () => choose(to, harder)
      }
      return byId('picker-trouble').scrollIntoView({ block: 'center' })
    }
    pins.clear()
    picker.close()
  }

  const drawPins = () => {
    byId('picker-home').textContent = pins.home() ? 'Take me home' : 'Set your home'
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

  anyway.addEventListener('click', () => goAnyway())
  // A different limit may make it possible after all.
  for (const limit of picker.querySelectorAll('input[name="hardest"]')) limit.addEventListener('change', () => explain(null))
  byId('go').addEventListener('click', () => {
    explain(null)
    drawPins()
    picker.showModal()
  })
  byId('picker-home').addEventListener('click', () => {
    picker.close()
    if (pins.home()) pins.goHome()
    else pins.aim(true)
  })
  for (const [id, kind] of NEAREST) {
    byId(id).hidden = !all.some((to) => to.kind === kind)
    byId(id).addEventListener('click', () => {
      const found = route.nearest(kind)
      if (typeof found !== 'string') return choose(found)
      explain(found)
      byId('picker-trouble').scrollIntoView({ block: 'center' })
    })
  }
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
