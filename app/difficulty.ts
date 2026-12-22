import type { Difficulty } from '../core/graph.ts'
import type { Platform } from './platform/types.ts'
import { load } from './saved.ts'
import { COLOURS } from './views/layers.ts'
import { colourName } from './words.ts'

/** Easiest first. */
export const LEVELS: Difficulty[] = ['novice', 'easy', 'intermediate', 'advanced']
const isLevel = (value: unknown): value is Difficulty => LEVELS.includes(value as Difficulty)

/** The hardest run they'll ski, kept between visits. */
export const savedHardest = (platform: Platform) => load<Difficulty>(platform, 'hardest', 'intermediate', isLevel)

/** Colours the buttons: the ones they'll ski lit, the harder ones greyed, their choice marked. */
export function light(buttons: Iterable<HTMLElement>, hardest: Difficulty) {
  for (const button of buttons) {
    const level = button.dataset['hardest'] as Difficulty
    button.style.setProperty('--run', COLOURS[level])
    // For the phone's own list (app/native-cards.ts).
    button.dataset['colour'] = COLOURS[level]
    button.classList.toggle('off', LEVELS.indexOf(level) > LEVELS.indexOf(hardest))
    button.setAttribute('aria-pressed', String(level === hardest))
  }
}

/** Builds a column of colour buttons, hardest at the top, for choosing. */
export function levelButtons(hardest: Difficulty, onChoose: (level: Difficulty) => void): HTMLElement {
  const column = document.createElement('div')
  column.className = 'levels'
  const buttons = [...LEVELS].reverse().map((level) => {
    const button = document.createElement('button')
    button.type = 'button'
    button.dataset['hardest'] = level
    const name = colourName(level)
    button.setAttribute('aria-label', name[0]!.toUpperCase() + name.slice(1))
    button.addEventListener('click', () => {
      light(buttons, level)
      onChoose(level)
    })
    return button
  })
  column.append(...buttons)
  light(buttons, hardest)
  return column
}
