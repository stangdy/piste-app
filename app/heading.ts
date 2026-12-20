import { facing, turnBetween, turnTowards } from '../core/heading.ts'
import type { Fix } from '../core/types.ts'
import type { Failure, Platform, Result, Stop } from './platform/types.ts'

/** Compasses report up to 60 times a second, which is more drawing than anyone can see. Milliseconds. */
const PACE = 60
/** How far to move towards each reading, so the beam glides rather than shakes. */
const SHARE = 0.35
const TOO_SMALL_TO_SEE = 0.5

export type Heading = ReturnType<typeof setUpHeading>

/** Works out which way the user faces, and calls back with each change. Null means unknown. */
export function setUpHeading(platform: Platform, show: (degrees: number | null) => void) {
  let stop: Stop | null = null
  let allowed = false
  let compass: number | null = null
  let fix: Fix | null = null
  let shown: number | null = null
  let last = 0

  const update = () => {
    const now = Date.now()
    const target = facing(compass, fix, now)
    if (target === null) {
      if (shown !== null) show((shown = null))
      return
    }
    if (shown !== null && compass !== null && now - last < PACE) return
    last = now
    // GPS alone reports once a second, so there is nothing to smooth.
    const next = shown === null || compass === null ? target : turnTowards(shown, target, SHARE)
    if (shown !== null && Math.abs(turnBetween(shown, next)) < TOO_SMALL_TO_SEE) return
    show((shown = next))
  }

  const pause = () => {
    stop?.()
    stop = null
    compass = null
  }
  const start = () => {
    if (!allowed || document.hidden) return
    stop ??= platform.compass.watch(
      (degrees) => {
        compass = degrees
        update()
      },
      (_reason: Failure) => {
        compass = null
        update()
      },
    )
  }
  document.addEventListener('visibilitychange', () => (document.hidden ? pause() : start()))

  /** Turns the compass on. Most phones show a question the first time, and only after a tap. */
  const ask = async (): Promise<Result> => {
    const result = await platform.compass.requestPermission()
    allowed ||= result.ok
    start()
    return result
  }
  // Some phones need no permission, or remember the answer. On the rest this does nothing until a tap.
  void ask()

  return {
    ask,
    now: () => shown,
    onFix(next: Fix | null) {
      fix = next
      update()
    },
  }
}
