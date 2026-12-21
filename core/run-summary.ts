import type { Difficulty } from './graph.ts'
import type { LineDetails } from './line-details.ts'

/** Flatter than this, a skier slows down and a snowboarder may have to push. */
const FLAT = 0.05
/** A flat stretch shorter than this goes unnoticed. Metres. */
const FLAT_STRETCH = 150
/** Each slope is measured over this much of the run. Metres. */
const WINDOW = 50
const NAMES: Record<Difficulty, string> = { novice: 'green', easy: 'blue', intermediate: 'red', advanced: 'black' }
/** About how steep each colour usually gets at its steepest. */
const USUAL_STEEPEST: Record<Difficulty, [low: number, high: number]> = { novice: [0, 0.15], easy: [0.1, 0.3], intermediate: [0.2, 0.45], advanced: [0.3, 1] }

const where = (along: number, length: number) => (along < length / 3 ? 'near the top' : along > (length * 2) / 3 ? 'near the bottom' : 'halfway down')
const roughly = (metres: number) => `${Math.round(metres / 50) * 50}\u00a0m`

/** The longest flat part, if there is one worth a mention. */
function flattest({ samples }: Pick<LineDetails, 'samples'>): { from: number; to: number } | null {
  let best: { from: number; to: number } | null = null
  let from: number | null = null
  let to = 0
  const keep = () => {
    if (from !== null && to - from >= FLAT_STRETCH && (!best || to - from > best.to - best.from)) best = { from, to }
    from = null
  }
  for (let i = 0, j = 0; i < samples.length; i++) {
    while (j < samples.length - 1 && samples[j]!.along - samples[i]!.along < WINDOW) j++
    const span = samples[j]!.along - samples[i]!.along
    if (span < WINDOW) break
    if (Math.abs(samples[j]!.ele - samples[i]!.ele) / span < FLAT) {
      from ??= samples[i]!.along
      to = samples[j]!.along
    } else keep()
  }
  keep()
  return best
}

/** A few plain sentences about what a run is like, from its shape alone. */
export function summariseRun(details: Pick<LineDetails, 'edge' | 'length' | 'rise' | 'steepest' | 'samples' | 'facing'>): string[] {
  const { edge, length, rise, steepest, facing } = details
  const average = length > 0 ? Math.abs(rise) / length : 0
  const out: string[] = []
  const size = length < 700 ? 'short' : length > 2000 ? 'long' : ''
  const feel = average < 0.1 ? 'gentle' : average < 0.2 ? 'steady' : average < 0.3 ? 'steep' : 'very steep'
  const colour = edge.difficulty ? `${NAMES[edge.difficulty]} run` : 'path'
  out.push(`A ${[size, feel].filter(Boolean).join(', ')} ${colour}.`.replace(/^A ([aeiou])/, 'An $1'))

  if (edge.difficulty) {
    const [low, high] = USUAL_STEEPEST[edge.difficulty]
    if (steepest.slope > high) out.push(`Steeper than most ${NAMES[edge.difficulty]}s at its steepest.`)
    else if (steepest.slope < low && length > 300) out.push(`Easy going for a ${NAMES[edge.difficulty]}.`)
  }
  // Worth saying only where it stands out from the rest.
  if (steepest.slope >= 0.2 && steepest.slope > average * 1.5) {
    out.push(`The steepest part, ${Math.round(steepest.slope * 100)}%, is ${where((steepest.from + steepest.to) / 2, length)}.`)
  }
  const flat = flattest(details)
  if (flat) out.push(`It flattens out for about ${roughly(flat.to - flat.from)} ${where((flat.from + flat.to) / 2, length)}: keep your speed up, especially on a snowboard.`)

  const way = ((facing % 360) + 360) % 360
  if (way >= 315 || way < 45) out.push('It faces north, so the snow tends to keep well, but it’s often in the shade.')
  else if (way >= 135 && way < 225) out.push('It faces south: sunny, and the snow softens as the day warms up.')
  return out
}
