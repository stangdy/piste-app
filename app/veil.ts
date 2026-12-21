const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))

/** How long to wait for their position before showing the map anyway. Milliseconds. */
const FIX_WAIT = 2500
/** Once in place, time for the tilt and the 3D detail to settle. Milliseconds. */
const SETTLE = 700
/** Never longer than this, whatever happens. Milliseconds. */
const LONGEST = 6000

/**
 * The map moves several times while it starts: the whole resort, then where they are, then
 * leaning back as the mountain's shape arrives. A cover hides that, then fades, so it opens in one calm move.
 */
export function liftVeil(mapReady: Promise<void>, firstFix: Promise<void>) {
  const veil = document.getElementById('veil')
  if (!veil) return
  const lift = () => {
    if (veil.classList.contains('gone')) return
    veil.classList.add('gone')
    veil.addEventListener('transitionend', () => veil.remove(), { once: true })
    setTimeout(() => veil.remove(), 1000)
  }
  void mapReady
    .then(() => Promise.race([firstFix, wait(FIX_WAIT)]))
    .then(() => wait(SETTLE))
    .then(lift)
  setTimeout(lift, LONGEST)
}
