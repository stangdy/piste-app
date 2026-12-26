import type { Destination } from '../core/places.ts'
import { COLOURS, LIFT_COLOUR, UNGRADED } from './views/layers.ts'

/** A badge for each kind of place, as on Apple Maps: its colour and an SF Symbol. */
export const BADGES: Record<Exclude<Destination['kind'], 'lift' | 'run'>, [colour: string, symbol: string]> = {
  restaurant: ['#ff9f0a', 'fork.knife'],
  toilets: ['#30b0c7', 'toilet.fill'],
  parking: ['#0a84ff', 'parkingsign'],
  settlement: ['#8e8e93', 'house.fill'],
  col: ['#a2845e', 'mountain.2.fill'],
  peak: ['#a2845e', 'mountain.2.fill'],
  pin: ['#d6246e', 'mappin'],
  sign: ['#5856d6', 'camera.fill'],
}

/** Where they are. */
export const HERE_BADGE: [colour: string, symbol: string] = ['#0a84ff', 'location.fill']

export const badgeOf = (to: Pick<Destination, 'kind' | 'difficulty'>): [colour: string, symbol: string] =>
  to.kind === 'lift' ? [LIFT_COLOUR, 'cablecar.fill'] : to.kind === 'run' ? [to.difficulty ? COLOURS[to.difficulty] : UNGRADED, 'figure.skiing.downhill'] : BADGES[to.kind]
