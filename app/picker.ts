import { destinations, type Destination } from '../core/places.ts'
import type { Difficulty } from '../core/graph.ts'
import type { Place, ResortPack } from '../core/resort.ts'
import { byId, makeButton } from './dom.ts'
import type { Pins } from './pins.ts'
import type { Platform } from './platform/types.ts'
import { load } from './saved.ts'
import { COLOURS } from './views/layers.ts'
import type { RouteGuide } from './route.ts'
import { COLOUR_NAMES, sign } from './words.ts'

/** Enough to choose from without scrolling far. */
const MOST_FOUND = 20
/** For comparing names however people type them: "col de l'aiguille" finds "Col de l’Aiguille". */
const plain = (text: string) => text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/’/g, "'").toLowerCase()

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
export async function setUpPicker(platform: Platform, pack: ResortPack, route: RouteGuide, pins: Pins) {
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
  const choice = (to: Destination) => {
    const button = makeButton('choice', ...(to.kind === 'lift' || to.kind === 'run' ? [sign({ ...to, kind: to.kind })] : []), to.name)
    button.addEventListener('click', () => choose(to))
    return button
  }
  const search = byId('search') as HTMLInputElement
  // Once searching, it stays tall until it closes: shrinking when a result takes the focus would move the result from under the finger.
  search.addEventListener('focus', () => search.closest('dialog')!.classList.add('searching'))
  search.closest('dialog')!.addEventListener('close', (event) => (event.currentTarget as HTMLElement).classList.remove('searching'))
  const find = () => {
    const wanted = plain(search.value.trim())
    picker.classList.toggle('searching', wanted !== '')
    // Names that start with it come first.
    const found = wanted ? all.filter((to) => plain(to.name).includes(wanted)).sort((a, b) => Number(plain(b.name).startsWith(wanted)) - Number(plain(a.name).startsWith(wanted))) : []
    byId('found').replaceChildren(...found.slice(0, MOST_FOUND).map(choice), ...(wanted && found.length === 0 ? ['Nothing here has that name.'] : []))
  }
  search.addEventListener('input', find)
  byId('picker-list').replaceChildren(
    ...GROUPS.flatMap(([title, kinds]) => {
      const group = all.filter((to) => kinds.includes(to.kind))
      if (group.length === 0) return []
      const section = document.createElement('details')
      section.dataset['kind'] = kinds[0]
      const summary = document.createElement('summary')
      summary.textContent = title
      section.append(
        summary,
        ...group.map(choice),
      )
      return [section]
    }),
  )

  anyway.addEventListener('click', () => goAnyway())
  // A different limit may make it possible after all.
  for (const limit of picker.querySelectorAll('input[name="hardest"]')) limit.addEventListener('change', () => explain(null))
  /** Opens the list, at one group of places if that is what they asked for. */
  const open = (kind?: Destination['kind']) => {
    explain(null)
    drawPins()
    search.value = ''
    find()
    picker.showModal()
    picker.scrollTop = 0
    if (!kind) return
    const group = picker.querySelector<HTMLDetailsElement>(`details[data-kind="${kind}"]`)
    if (!group) return
    group.open = true
    group.scrollIntoView({ block: 'center' })
  }
  byId('go').addEventListener('click', () => open())
  byId('food').addEventListener('click', () => open('restaurant'))

  // The hardest run they'll ski: a shortcut shows it in its colour, and it is kept for next time.
  const limits = [...picker.querySelectorAll<HTMLInputElement>('input[name="hardest"]')]
  const levels = limits.map((input) => input.value as Difficulty)
  const kept = await load<Difficulty>(platform, 'hardest', 'intermediate', (value): value is Difficulty => levels.includes(value as Difficulty))
  const chooser = byId('max-runs') as HTMLDialogElement
  const showLimit = () => {
    const level = limits.find((input) => input.checked)!.value as Difficulty
    const button = byId('max-run')
    button.style.setProperty('--run', COLOURS[level])
    byId('max-run-word').textContent = `Up to ${COLOUR_NAMES[level]}`
    button.setAttribute('aria-label', `Hardest run: ${COLOUR_NAMES[level]}. Change it`)
    for (const choice of chooser.querySelectorAll<HTMLElement>('[data-hardest]')) choice.setAttribute('aria-pressed', String(choice.dataset['hardest'] === level))
  }
  for (const input of limits) {
    input.checked = input.value === kept.get()
    input.addEventListener('change', () => {
      void kept.set(input.value as Difficulty)
      showLimit()
    })
  }
  for (const choice of chooser.querySelectorAll<HTMLElement>('[data-hardest]')) {
    choice.style.setProperty('--run', COLOURS[choice.dataset['hardest'] as Difficulty])
    choice.addEventListener('click', () => {
      const input = limits.find(({ value }) => value === choice.dataset['hardest'])!
      input.checked = true
      input.dispatchEvent(new Event('change'))
      chooser.close()
    })
  }
  byId('max-run').addEventListener('click', () => chooser.showModal())
  showLimit()
  byId('picker-home').addEventListener('click', () => {
    picker.close()
    if (pins.home()) pins.goHome()
    else pins.aim(true)
  })
  const goNearest = (kind: Place['kind']) => {
    const found = route.nearest(kind)
    if (typeof found !== 'string') return choose(found)
    explain(found)
    byId('picker-trouble').scrollIntoView({ block: 'center' })
  }
  for (const [id, kind] of NEAREST) {
    byId(id).hidden = !all.some((to) => to.kind === kind)
    byId(id).addEventListener('click', () => goNearest(kind))
  }
  // Nobody wants to compare toilets, so this goes straight to the nearest. The list opens only to say why not.
  byId('toilets').hidden = !all.some((to) => to.kind === 'toilets')
  byId('toilets').addEventListener('click', () => {
    open()
    goNearest('toilets')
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
