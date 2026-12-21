import { clockOf, hoursOn, liftNow, type LiftNow, type LiveState } from '../core/lift-hours.ts'
import { t } from './i18n.ts'
import { clockIn, dateIn, minuteOfDay } from '../core/clock.ts'
import type { LiftFeed, ResortPack } from '../core/resort.ts'
import type { Platform } from './platform/types.ts'
import { stopLifts } from './views/scenery.ts'

/** How often to look again. Milliseconds. */
const EVERY = 60_000
const ASK_EVERY = 120_000
/** Word from the resort older than this is no longer news. Milliseconds. */
const STALE = 15 * 60_000

/** Reads each feed's own layout into one answer: each lift's state, by name. */
const READERS: Record<LiftFeed['format'], (body: unknown) => Record<string, LiveState>> = {
  // Stands in until the resort's real feed is known, so that everything around it can be built and tested.
  example: (body) => (body as { lifts: Record<string, LiveState> }).lifts,
}


/** Which lifts are running: from their hours, and from the resort's live word once it allows that. */
export function setUpLiftsOpen(platform: Platform, pack: ResortPack, onChange: () => void) {
  let online = false
  platform.connectivity.watch((now) => (online = now))
  const lifts = [...new Set(pack.graph.edges.filter((edge) => edge.kind === 'lift' && edge.name).map((edge) => edge.name!))]
  let live: { states: Record<string, LiveState>; time: number } | null = null
  let states = new Map<string, LiftNow>()

  const check = () => {
    // Lift hours are the resort's, whatever the phone's own clock says.
    const now = Date.now()
    const minute = minuteOfDay(pack.timeZone, now)
    const fresh = live && now - live.time < STALE ? live.states : {}
    states = new Map(lifts.map((name) => [name, liftNow(hoursOn(pack.liftHours, name, dateIn(pack.timeZone, now)), minute, fresh[name] ?? null)]))
    // Chairs hang still on a lift that isn't running. A lift nobody knows about keeps moving.
    stopLifts(lifts.filter((name) => ['closed', 'hold'].includes(states.get(name)!.state)))
    // Not on the first look, while the app is still being set up.
    if (started) onChange()
  }

  const feed = pack.liftFeed
  const ask = async () => {
    if (!feed?.approved || !online) return
    try {
      const response = await fetch(feed.url, { cache: 'no-store' })
      if (!response.ok) return
      live = { states: READERS[feed.format](await response.json()), time: Date.now() }
      check()
    } catch {
      // No signal, or the feed changed: the hours still stand.
    }
  }

  let started = false
  check()
  started = true
  void ask()
  setInterval(check, EVERY)
  setInterval(() => void ask(), ASK_EVERY)

  return {
    /** A line for a lift's card, or null if nothing is known. */
    describe(name: string): string | null {
      const now = states.get(name)
      if (!now || now.state === 'unknown') return null
      const word = now.live && live ? ` (${t('resort, {time}', { time: clockIn(pack.timeZone, live.time) })})` : ''
      if (now.state === 'hold') return `${t('Stopped for now')}${word}.`
      if (now.state === 'open') return now.closes ? `${t('Open until {time}', { time: clockOf(now.closes) })}${word}.` : `${t('Open')}${word}.`
      return now.opens !== null ? `${t('Closed now. Opens at {time}', { time: clockOf(now.opens) })}${word}.` : `${t('Closed for today')}${word}.`
    },
  }
}
