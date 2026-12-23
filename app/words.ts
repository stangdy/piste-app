import type { Difficulty } from '../core/graph.ts'
import { en, number, t } from './i18n.ts'
import { COLOURS, LIFT_COLOUR, UNGRADED } from './views/layers.ts'

/** In English: looked up with t() when shown. */
export const COLOUR_NAMES: Record<Difficulty, string> = { novice: en('green'), easy: en('blue'), intermediate: en('red'), advanced: en('black') }
const RUNS: Record<Difficulty, string> = { novice: en('green run'), easy: en('blue run'), intermediate: en('red run'), advanced: en('black run') }

/** "red", in their language. */
export const colourName = (difficulty: Difficulty) => t(COLOUR_NAMES[difficulty])
/** "red run", in their language. */
export const runName = (difficulty: Difficulty) => t(RUNS[difficulty])

interface Named {
  kind: 'lift' | 'run' | 'link'
  name: string | null
  difficulty: Difficulty | null
}

/** "Plan Bois, blue run", or the nearest thing for lines with no name. */
export function describeLine({ kind, name, difficulty }: Named): string {
  if (kind === 'lift') return name ? t('{name} lift', { name }) : t('Unnamed lift')
  if (!difficulty) return name ?? t('Connecting path')
  const run = runName(difficulty)
  return name ? `${name}, ${run}` : t('Unnamed {run}', { run })
}

/**
 * What to call a line beside its colour mark: its own name, with no colour in words, as the mark shows it.
 * "Plan Bois", "Grand Plan lift", "Unnamed run".
 */
export function lineName(line: Named): string {
  if (line.kind === 'lift' || !line.difficulty) return describeLine(line)
  return line.name ?? t('Unnamed run')
}

/** "80 m", "450 m", "1.2 km", never split across two lines. */
export const metres = (value: number) =>
  value < 995 ? `${Math.max(10, Math.round(value / 10) * 10)}\u00a0m` : `${number(value / 1000, 1)}\u00a0km`

/** A dot in the run's colour, or a square for a lift. */
export function sign({ kind, difficulty }: Named): HTMLElement {
  const element = document.createElement('span')
  element.className = 'sign'
  element.dataset['kind'] = kind
  element.style.setProperty('--sign', kind === 'lift' ? LIFT_COLOUR : difficulty ? COLOURS[difficulty] : UNGRADED)
  return element
}
