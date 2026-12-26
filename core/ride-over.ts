/** Never closer to straight down than this, however steep the mountain. */
const LEAST_LEAN = 20
/**
 * How far above the ground the line of sight passes, for each metre from the place looked at. More where a ridge
 * could stand halfway: only just clear of the middle of the screen, it would still fill the bottom half.
 */
const CLEAR_BY = 0.06
const CLEAR_HALFWAY = 0.25

/** What the camera looks at, and the ground behind it. */
export interface Sight {
  /** Heights of the ground, evenly spaced from the place looked at back towards the camera, the place itself first. */
  ground: (number | undefined)[]
  /** Metres between them. */
  apart: number
  /** The height the camera is measured from: about that of the place looked at. */
  from: number
  /** How far off the camera is, in a straight line. */
  away: number
}

/** Whether the camera, leaning back this far, sees the place it looks at over all the ground between. */
function sees({ ground, apart, from, away }: Sight, lean: number): boolean {
  const angle = (lean * Math.PI) / 180
  const back = away * Math.sin(angle)
  const place = ground[0] ?? from
  const rise = from + away * Math.cos(angle) - place
  const over = (height: number | undefined, share: number) => height === undefined || place + rise * share >= height + (CLEAR_BY + CLEAR_HALFWAY * (1 - share)) * share * back
  const last = Math.min(ground.length - 1, Math.floor(back / apart))
  for (let i = 1; i <= last; i++) if (!over(ground[i], (i * apart) / back)) return false
  // And right under the camera, between two of them, so that it climbs with the slope and not in steps.
  const [near, far] = [ground[last], ground[last + 1]]
  return near === undefined || far === undefined || over(near + (far - near) * (back / apart - last), 1)
}

/**
 * How far the camera can lean back and still see the place it looks at: all the way it wants to, or as far as takes
 * it over the mountain in between.
 */
export function leanOver(sight: Sight, wanted: number): number {
  if (wanted <= LEAST_LEAN || sees(sight, wanted)) return wanted
  let [clear, hidden] = [LEAST_LEAN, wanted]
  for (let i = 0; i < 9; i++) {
    const middle = (clear + hidden) / 2
    if (sees(sight, middle)) clear = middle
    else hidden = middle
  }
  return clear
}
