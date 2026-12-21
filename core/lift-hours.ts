import type { LiftSeason } from './resort.ts'

/** Minutes after midnight. */
export type Spell = [open: number, close: number]

/** What the resort's own feed says about a lift, when there is one. */
export type LiveState = 'open' | 'closed' | 'hold'

export type LiftNow =
  | { state: 'open'; closes: number; live: boolean }
  | { state: 'closed'; opens: number | null; live: boolean }
  /** Stopped for a while, often for wind, as the feed says. */
  | { state: 'hold'; live: true }
  | { state: 'unknown' }

const minutes = (text: string) => {
  const [hours, mins] = text.split(':').map(Number)
  return hours! * 60 + mins!
}

/** When a lift runs on a day given as YYYY-MM-DD. Null if the hours aren't known; empty if it doesn't run. */
export function hoursOn(seasons: LiftSeason[] | null, lift: string, day: string): Spell[] | null {
  const season = seasons?.find(({ from, to }) => day >= from && day <= to)
  if (!seasons) return null
  if (!season) return []
  const spells = season.lifts[lift]
  if (!spells) return null
  return spells.map((spell) => {
    const [open, close] = spell.split('-')
    return [minutes(open!), minutes(close!)]
  })
}

/** Whether a lift is running at this minute of the day, from its hours and, if there is word from the resort, from that. */
export function liftNow(spells: Spell[] | null, minute: number, live: LiveState | null = null): LiftNow {
  if (live === 'hold') return { state: 'hold', live: true }
  const running = spells?.find(([open, close]) => minute >= open && minute < close)
  const opens = spells?.find(([open]) => open > minute)?.[0] ?? null
  if (live === 'closed') return { state: 'closed', opens: null, live: true }
  if (live === 'open') return { state: 'open', closes: running?.[1] ?? spells?.at(-1)?.[1] ?? 0, live: true }
  if (!spells) return { state: 'unknown' }
  return running ? { state: 'open', closes: running[1], live: false } : { state: 'closed', opens, live: false }
}

/** "09:05" for a minute of the day. */
export const clockOf = (minute: number) => `${String(Math.floor(minute / 60)).padStart(2, '0')}:${String(minute % 60).padStart(2, '0')}`
