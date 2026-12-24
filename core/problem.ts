import type { LatLon } from './types.ts'

/** A problem someone reports, as their phone sends it. */
export interface Problem {
  /** Made by the phone, so that one sent twice counts once. */
  id: string
  text: string
  /** When it was written, by the phone's clock. Milliseconds. */
  written: number
  /** About the app and the phone: version, model, resort, language, map and so on. */
  about: Record<string, string>
  /** The last few things that went wrong in the app, as it noticed them. */
  errors: string[]
  /** Only if they chose to add it. */
  at?: LatLon
  /** A picture of the screen, as a JPEG `data:` address. Only if they chose to add it. */
  picture?: string
}

/** What has become of a report. `received` until someone has looked. */
export const STATES = ['received', 'looking', 'fixed', 'closed'] as const
export type State = (typeof STATES)[number]

/** What whoever sent a report is told about it: never the report itself. */
export interface Answer {
  state: State
  reply?: string
  /** When it last changed, by the relay's clock. Milliseconds. */
  at: number
  /** Every state it has been in, the first first. */
  steps?: Step[]
}

/** A state, and when a report came to it. */
export interface Step {
  state: State
  at: number
}

/** Reports are wiped after this long. Milliseconds. */
export const KEEP_PROBLEM = 90 * 24 * 60 * 60 * 1000
export const MOST_WORDS = 2000
const MOST_PICTURE = 900_000
const JPEG = /^data:image\/jpeg;base64,[A-Za-z0-9+/]+=*$/

/** A report that came from anyone at all, checked and cut to size; null if it isn't one. Its words are never to be trusted. */
export function readProblem(value: unknown): Problem | null {
  if (typeof value !== 'object' || value === null) return null
  const { id, text, written, about, errors, at, picture } = value as Record<string, unknown>
  if (typeof id !== 'string' || !/^[0-9a-f]{16}$/.test(id) || typeof text !== 'string' || !text.trim()) return null
  if (typeof written !== 'number' || !Number.isFinite(written)) return null
  const { lat, lon } = (typeof at === 'object' && at !== null ? at : {}) as Record<string, unknown>
  const placed = typeof lat === 'number' && typeof lon === 'number' && Math.abs(lat) <= 90 && Math.abs(lon) <= 180
  return {
    id,
    text: text.trim().slice(0, MOST_WORDS),
    written: Math.round(written),
    about: Object.fromEntries(
      Object.entries(typeof about === 'object' && about !== null ? about : {})
        .filter((entry): entry is [string, string] => typeof entry[1] === 'string')
        .slice(0, 12)
        .map(([key, words]) => [key.slice(0, 20), words.slice(0, 250)]),
    ),
    errors: (Array.isArray(errors) ? errors : []).filter((each) => typeof each === 'string').slice(-5).map((each: string) => each.slice(0, 400)),
    ...(placed && { at: { lat, lon } }),
    ...(typeof picture === 'string' && picture.length <= MOST_PICTURE && JPEG.test(picture) && { picture }),
  }
}

export const MOST_REPLY = 1000
/** As many as a phone may ask about at once. */
export const MOST_ASKED = 30

/** A state and perhaps some words in reply, cut to size; null if it isn't one. */
export function readAnswer(value: unknown, at: number): Answer | null {
  if (typeof value !== 'object' || value === null) return null
  const { state, reply } = value as Record<string, unknown>
  const known = STATES.find((each) => each === state)
  if (!known) return null
  const words = typeof reply === 'string' ? reply.trim().slice(0, MOST_REPLY) : ''
  return { state: known, ...(words && { reply: words }), at }
}

/** As many steps as a report could sensibly go through. */
const MOST_STEPS = 12
const readSteps = (value: unknown): Step[] =>
  (Array.isArray(value) ? value : []).slice(0, MOST_STEPS).flatMap((each: { state?: unknown; at?: unknown } | null) => {
    const state = STATES.find((known) => known === each?.state)
    return state && typeof each!.at === 'number' && Number.isFinite(each!.at) ? [{ state, at: each!.at }] : []
  })

/** Every state so far: as kept, or worked out from the last one for a report from before they were. `received` is when it came. */
export const stepsSoFar = (answer: Answer | null | undefined, received: number): Step[] => {
  const kept = readSteps(answer?.steps)
  if (kept.length > 0) return kept
  return [{ state: 'received', at: received }, ...(answer && answer.state !== 'received' ? [{ state: answer.state, at: answer.at }] : [])]
}

/** An answer given to a report, with its state added to those before it, unless only the words have changed. */
export function answered(before: Answer | undefined, received: number, next: Answer): Answer {
  const steps = stepsSoFar(before, received)
  return { ...next, steps: steps.at(-1)!.state === next.state ? steps : [...steps, { state: next.state, at: next.at }].slice(-MOST_STEPS) }
}

/** A report as the phone that wrote it remembers it. */
export interface Mine {
  id: string
  text: string
  written: number
  sent: boolean
  answer: Answer | null
  /** The time of the last answer they have looked at; 0 for none. */
  seen: number
}

export function isMine(value: unknown): value is Mine[] {
  return Array.isArray(value) && value.every((each) => {
    if (typeof each !== 'object' || each === null) return false
    const { id, text, written, sent, answer, seen } = each as Record<string, unknown>
    const told = answer === null || (typeof answer === 'object' && readAnswer(answer, 0) !== null && typeof (answer as Answer).at === 'number')
    return typeof id === 'string' && typeof text === 'string' && typeof written === 'number' && typeof sent === 'boolean' && typeof seen === 'number' && told
  })
}

/** Something about it has changed since they last looked. */
export const isNews = ({ answer, seen }: Mine) => answer !== null && answer.state !== 'received' && answer.at > seen

/** What the relay said about each, added to what the phone remembers. One it says nothing of stays as it was. */
export function withAnswers(mine: readonly Mine[], answers: unknown): Mine[] {
  const told = (typeof answers === 'object' && answers !== null ? answers : {}) as Record<string, unknown>
  return mine.map((each) => {
    const given = Object.hasOwn(told, each.id) ? told[each.id] : undefined
    const at = (given as Answer | undefined)?.at
    const answer = typeof at === 'number' && Number.isFinite(at) ? readAnswer(given, at) : null
    const steps = readSteps((given as Answer | undefined)?.steps)
    return answer ? { ...each, sent: true, answer: { ...answer, ...(steps.length > 0 && { steps }) } } : each
  })
}
