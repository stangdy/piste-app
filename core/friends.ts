import type { Phrase } from './phrase.ts'
import { tidyName } from './pin-link.ts'
import type { LatLon } from './types.ts'

/** Letters that can't be mistaken for each other when read out or typed: no 0/O, 1/I/L. */
const LETTERS = '23456789ABCDEFGHJKMNPQRSTUVWXYZ'
const CODE_LENGTH = 8
/** Positions are wiped this long after they were sent. Milliseconds. */
export const KEEP = 24 * 60 * 60 * 1000
/** The longest a group may be set up for, short of having no end. Milliseconds. */
const LONGEST_GROUP = 366 * 24 * 60 * 60 * 1000
/** How long a group lasts if whoever started it doesn't say. Days. */
export const USUAL_DAYS = 7

/**
 * When a new group ends, from what its first phone asked for: a time up to a year ahead, or null for no end.
 * Undefined if what it asked for makes no sense.
 */
export function readUntil(value: unknown, now: number): number | null | undefined {
  if (value === null) return null
  if (value === undefined) return now + USUAL_DAYS * 24 * 60 * 60 * 1000
  return typeof value === 'number' && value > now && value <= now + LONGEST_GROUP ? Math.round(value) : undefined
}

/** Watching a friend live lasts this long after the last word of it. Milliseconds. */
export const WATCH = 45_000

/** A group holds no more than this many people. */
export const MOST = 30
/** A secret is this many hex digits. */
const SECRET = /^[0-9a-f]{32}$/
const ID = /^[0-9a-f]{12}$/

/** A new group code from random numbers in [0, 1), such as Math.random or a better source. */
export const newCode = (random: () => number): string =>
  Array.from({ length: CODE_LENGTH }, () => LETTERS[Math.floor(random() * LETTERS.length)]).join('')

/** How a code is shown: two groups of four, easier to read out. */
export const showCode = (code: string): string => `${code.slice(0, 4)}-${code.slice(4)}`

/** A code typed in, or a link with one in it, as a code; null if there isn't one. Lower case and dashes are fine. */
export function readCode(text: string): string | null {
  const linked = /[#&]friends=([^&\s]+)/.exec(text)?.[1]
  const typed = (linked ?? text).toUpperCase().replace(/[\s-]/g, '')
  return typed.length === CODE_LENGTH && [...typed].every((letter) => LETTERS.includes(letter)) ? typed : null
}

/** The part of a link after the #, which browsers never send anywhere. */
export const friendsHash = (code: string): string => `#friends=${code}`

/** What each phone sends: a secret that only it knows, so that nobody else can move it. */
export interface Report {
  secret: string
  /** What others know it by. */
  id: string
  name: string
  at: LatLon
  /** The friend it is watching live, if any, whose phone then sends more often. */
  watch?: string
}

/** What each phone gets back for everyone in its group. */
export interface Friend {
  id: string
  name: string
  at: LatLon
  /** When it was sent, by the relay's clock. Milliseconds. */
  time: number
}

/** Kept by the relay: a friend with their secret. */
export type Member = Friend & { secret: string; watching?: { id: string; until: number } }

/** A report that came from anyone at all, checked; null if it isn't one. */
export function readReport(value: unknown): Report | null {
  if (typeof value !== 'object' || value === null) return null
  const { secret, id, name, at, watch } = value as Record<string, unknown>
  const { lat, lon } = (at ?? {}) as Record<string, unknown>
  if (typeof secret !== 'string' || !SECRET.test(secret) || typeof id !== 'string' || !ID.test(id)) return null
  if (typeof lat !== 'number' || typeof lon !== 'number' || Math.abs(lat) > 90 || Math.abs(lon) > 180) return null
  const tidy = typeof name === 'string' ? tidyName(name) : null
  const watching = typeof watch === 'string' && ID.test(watch) && watch !== id
  return tidy ? { secret, id, name: tidy, at: { lat: round(lat), lon: round(lon) }, ...(watching && { watch }) } : null
}

/** About a metre: no more is needed, so no more is kept. */
const round = (degrees: number) => Math.round(degrees * 1e5) / 1e5

/** Those who sent something in the last day. */
export const current = (members: Member[], now: number): Member[] => members.filter(({ time }) => now - time < KEEP)

/** The group after a report: theirs replaces what they sent before. Null if the group is full. */
export function take(members: Member[], report: Report, now: number): Member[] | null {
  const others = current(members, now).filter(({ secret }) => secret !== report.secret)
  if (others.length >= MOST) return null
  const { watch, ...place } = report
  return [...others, { ...place, time: now, ...(watch && { watching: { id: watch, until: now + WATCH } }) }]
}

/** The names of those watching this one live. */
export const watchers = (members: Member[], id: string, now: number): string[] =>
  members.filter(({ watching }) => watching?.id === id && now < watching.until).map(({ name }) => name)

/** The group as everyone may see it: no secrets, newest first. */
export const visible = (members: Member[], now: number): Friend[] =>
  current(members, now)
    .map(({ id, name, at, time }) => ({ id, name, at, time }))
    .sort((a, b) => b.time - a.time)

/** How long ago, in words. Milliseconds. */
export function ago(milliseconds: number): Phrase {
  const minutes = Math.floor(Math.max(0, milliseconds) / 60_000)
  if (minutes < 1) return { text: 'just now' }
  if (minutes < 60) return { text: '{minutes} min ago', vars: { minutes } }
  const hours = Math.floor(minutes / 60)
  return minutes % 60 && hours < 3 ? { text: '{hours} h {minutes} min ago', vars: { hours, minutes: minutes % 60 } } : { text: '{hours} h ago', vars: { hours } }
}
