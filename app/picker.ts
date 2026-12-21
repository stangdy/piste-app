import { destinations, type Destination } from '../core/places.ts'
import { en, t } from './i18n.ts'
import type { Difficulty } from '../core/graph.ts'
import type { Place, ResortPack } from '../core/resort.ts'
import { byId, makeButton } from './dom.ts'
import type { Pins } from './pins.ts'
import type { Platform } from './platform/types.ts'
import { light, savedHardest } from './difficulty.ts'
import { COLOURS } from './views/layers.ts'
import type { RouteGuide } from './route.ts'
import { colourName, runName, sign } from './words.ts'

/** Enough to choose from without scrolling far. */
const MOST_FOUND = 20
/** For comparing names however people type them: "col de l'aiguille" finds "Col de l’Aiguille". */
const plain = (text: string) => text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/’/g, "'").toLowerCase()

const GROUPS: [title: string, kinds: Destination['kind'][]][] = [
  [en('Lifts'), ['lift']],
  [en('Runs'), ['run']],
  [en('Food and drink'), ['restaurant']],
  [en('Toilets'), ['toilets']],
  [en('Car parks'), ['parking']],
  [en('Villages and passes'), ['settlement', 'col', 'peak']],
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
        anyway.textContent = t('Show with a {run}', { run: runName(harder) })
        goAnyway = () => choose(to, harder)
      }
      return byId('picker-trouble').scrollIntoView({ block: 'center' })
    }
    pins.clear()
    picker.close()
  }

  const drawPins = () => {
    byId('picker-home').textContent = t(pins.home() ? 'Take me home' : 'Set your home')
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
        const remove = makeButton('choice', t('Remove'))
        remove.setAttribute('aria-label', t('Remove {name}', { name: pin.name }))
        remove.addEventListener('click', () => {
          // Asks once more, as there is no way to undo it.
          if (remove.dataset['sure'] === undefined) {
            remove.dataset['sure'] = ''
            remove.textContent = t('Sure?')
            remove.setAttribute('aria-label', t('Yes, remove {name}', { name: pin.name }))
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
    byId('found').replaceChildren(...found.slice(0, MOST_FOUND).map(choice), ...(wanted && found.length === 0 ? [t('Nothing here has that name.')] : []))
  }
  search.addEventListener('input', find)
  byId('picker-list').replaceChildren(
    ...GROUPS.flatMap(([title, kinds]) => {
      const group = all.filter((to) => kinds.includes(to.kind))
      if (group.length === 0) return []
      const section = document.createElement('details')
      section.dataset['kind'] = kinds[0]
      const summary = document.createElement('summary')
      summary.textContent = t(title)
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
  byId('runs').addEventListener('click', () => open('run'))
  byId('lifts').addEventListener('click', () => open('lift'))

  // The hardest run they'll ski: a shortcut shows it in its colour, and it is kept for next time.
  const limits = [...picker.querySelectorAll<HTMLInputElement>('input[name="hardest"]')]
  const kept = await savedHardest(platform)
  const button = byId('difficulty')
  const pop = byId('difficulty-pop')
  const choices = [...pop.querySelectorAll<HTMLElement>('[data-hardest]')]
  const showLimit = () => {
    const level = limits.find((input) => input.checked)!.value as Difficulty
    button.style.setProperty('--run', COLOURS[level])
    button.setAttribute('aria-label', t('Difficulty: {colour}', { colour: colourName(level) }))
    light(choices, level)
  }
  for (const input of limits) {
    input.checked = input.value === kept.get()
    input.addEventListener('change', () => {
      void kept.set(input.value as Difficulty)
      showLimit()
    })
  }
  // It opens just above the button.
  pop.addEventListener('beforetoggle', (event) => {
    if ((event as ToggleEvent).newState !== 'open') return
    const { left, width, top } = button.getBoundingClientRect()
    pop.style.left = `${left + width / 2 - 38}px`
    pop.style.bottom = `${innerHeight - top + 8}px`
  })
  for (const choice of choices) {
    choice.addEventListener('click', () => {
      const input = limits.find(({ value }) => value === choice.dataset['hardest'])!
      input.checked = true
      input.dispatchEvent(new Event('change'))
      // A moment to see it light up, then it glides back down into the button.
      setTimeout(() => {
        pop.classList.add('leaving')
        setTimeout(() => {
          pop.hidePopover()
          pop.classList.remove('leaving')
        }, 320)
      }, 300)
    })
  }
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
