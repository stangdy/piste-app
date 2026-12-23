const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))

/** How long to wait for their position before showing the map anyway. Milliseconds. */
const FIX_WAIT = 2500
/** Once in place, time for the tilt and the 3D detail to settle. Milliseconds. */
const SETTLE = 700
/** The opening takes this long, so the logo is whole before it lifts. Milliseconds. */
const OPENING = 1600
/** Never longer than this, whatever happens. Milliseconds. */
const LONGEST = 6000

/**
 * The map moves several times while it starts: the whole resort, then where they are, then
 * leaning back as the mountain's shape arrives. The opening (the icon becoming the logo) covers that,
 * holds until the map is in place, then lifts away, so it opens in one calm move.
 */
/** When the opening began: its first frame on screen (see index.html). */
function began(): Promise<number> {
  const veil = document.getElementById('veil')
  if (!veil) return Promise.resolve(0)
  return new Promise((resolve) => {
    const check = () => {
      const at = veil.dataset['began']
      if (at === undefined) return false
      resolve(Number(at))
      return true
    }
    if (check()) return
    const watch = new MutationObserver(() => check() && watch.disconnect())
    watch.observe(veil, { attributes: true, attributeFilter: ['data-began'] })
  })
}

/** Resolves once the opening has played, so the first-time set-up waits for it. */
export const openingPlayed = () => began().then((at) => wait(at + OPENING - performance.now()))

export function liftVeil(mapReady: Promise<void>, firstFix: Promise<void>) {
  const veil = document.getElementById('veil')
  if (!veil) return
  const lift = () => {
    if (veil.classList.contains('gone')) return
    veil.classList.add('gone')
    setTimeout(() => veil.remove(), 700)
  }
  void mapReady
    .then(() => Promise.race([firstFix, wait(FIX_WAIT)]))
    .then(() => wait(SETTLE))
    .then(openingPlayed)
    .then(lift)
  setTimeout(lift, LONGEST)
}
