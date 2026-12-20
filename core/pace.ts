/** This many pictures are timed before judging. */
const ENOUGH = 90
/** Slower than this for most of them, and moving the map feels heavy. Milliseconds. */
const HEAVY = 50

/**
 * Judges whether a phone keeps up, from the milliseconds each picture took. Half of them
 * have to be slow, as even a fast phone stumbles now and then. Null until it can tell.
 */
export function createPaceCheck(): (took: number) => 'fine' | 'slow' | null {
  let times: number[] = []
  return (took) => {
    times.push(took)
    if (times.length < ENOUGH) return null
    const middle = times.sort((a, b) => a - b)[ENOUGH >> 1]!
    times = []
    return middle > HEAVY ? 'slow' : 'fine'
  }
}
