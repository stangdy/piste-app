import type { Difficulty } from '../core/graph.ts'
import { COLOURS, LIFT_COLOUR, UNGRADED } from './views/layers.ts'

export const COLOUR_NAMES: Record<Difficulty, string> = { novice: 'green', easy: 'blue', intermediate: 'red', advanced: 'black' }

interface Named {
  kind: 'lift' | 'run' | 'link'
  name: string | null
  difficulty: Difficulty | null
}

/** "Plan Bois, blue run", or the nearest thing for lines with no name. */
export function describeLine({ kind, name, difficulty }: Named): string {
  if (kind === 'lift') return `${name ?? 'Unnamed'} lift`
  if (!difficulty) return name ?? 'Connecting path'
  const run = `${COLOUR_NAMES[difficulty]} run`
  return name ? `${name}, ${run}` : `Unnamed ${run}`
}

/** "80 m", "450 m", "1.2 km", never split across two lines. */
export const metres = (value: number) =>
  value < 995 ? `${Math.max(10, Math.round(value / 10) * 10)}\u00a0m` : `${(value / 1000).toFixed(1)}\u00a0km`

/** A dot in the run's colour, or a square for a lift. */
export function sign({ kind, difficulty }: Named): HTMLElement {
  const element = document.createElement('span')
  element.className = 'sign'
  element.dataset['kind'] = kind
  element.style.setProperty('--sign', kind === 'lift' ? LIFT_COLOUR : difficulty ? COLOURS[difficulty] : UNGRADED)
  return element
}
