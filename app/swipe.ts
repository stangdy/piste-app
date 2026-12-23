/** How far a line slides to show a button beside it, and how much of its width triggers the button outright. */
const BUTTON = 88
const ALL_THE_WAY = 0.6
/** Less than this is a tap. Pixels. */
const STILL = 8

/** Whichever line is slid aside now: only one at a time, as in Mail. */
let closeOpen: (() => void) | null = null

/**
 * Lets a line be slid sideways to show the button behind it on either side, as in Apple Mail:
 * `right` when slid left, `left` when slid right. Slid most of the way across, it does it straight away.
 */
export function swipeable(line: HTMLElement, left: HTMLElement, right: HTMLElement) {
  let at = 0
  let start: { x: number; y: number; from: number } | null = null
  let sliding = false
  const close = () => settle(0)
  const move = (x: number) => {
    at = x
    line.style.translate = `${x}px 0`
    left.style.width = `${Math.max(BUTTON, x)}px`
    right.style.width = `${Math.max(BUTTON, -x)}px`
    // Out of sight behind a closed line, or their colour shows round its corners.
    left.style.opacity = x > 0 ? '1' : '0'
    right.style.opacity = x < 0 ? '1' : '0'
  }
  const settle = (x: number) => {
    line.classList.remove('sliding')
    move(x)
    if (x !== 0) closeOpen = close
    else if (closeOpen === close) closeOpen = null
  }
  line.addEventListener('pointerdown', (event) => {
    if (closeOpen !== close) closeOpen?.()
    start = { x: event.clientX, y: event.clientY, from: at }
    sliding = false
  })
  line.addEventListener('pointermove', (event) => {
    if (!start) return
    const [x, y] = [event.clientX - start.x, event.clientY - start.y]
    if (!sliding) {
      if (Math.abs(x) < STILL || Math.abs(x) < Math.abs(y)) return
      sliding = true
      line.setPointerCapture(event.pointerId)
      line.classList.add('sliding')
    }
    move(start.from + x)
  })
  line.addEventListener('pointerup', () => {
    start = null
    if (!sliding) return
    const button = at > 0 ? left : right
    const far = Math.abs(at) > line.offsetWidth * ALL_THE_WAY
    settle(!far && Math.abs(at) > BUTTON / 2 ? Math.sign(at) * BUTTON : 0)
    if (far) button.click()
  })
  line.addEventListener('pointercancel', () => {
    start = null
    settle(0)
  })
  // The end of a slide isn't a tap, and a tap on a line slid aside only puts it back.
  line.addEventListener(
    'click',
    (event) => {
      if (!sliding && at === 0) return
      event.stopImmediatePropagation()
      if (!sliding) close()
      sliding = false
    },
    { capture: true },
  )
  move(0)
  left.addEventListener('click', close)
  // Reached from a keyboard, a button comes out from behind the line.
  left.addEventListener('focus', () => left.matches(':focus-visible') && settle(BUTTON))
  right.addEventListener('focus', () => right.matches(':focus-visible') && settle(-BUTTON))
}
