/**
 * A small panel that pops out of a button in the bottom bar, above it, and glides back into the
 * button once something is chosen. Wider ones stay on screen, still pointing at their button.
 */
export function popOut(button: HTMLElement, pop: HTMLElement, beforeOpening: () => void = () => {}) {
  pop.addEventListener('beforetoggle', (event) => {
    if ((event as ToggleEvent).newState !== 'open') return
    beforeOpening()
    const { left, width, top } = button.getBoundingClientRect()
    pop.style.bottom = `${innerHeight - top + 8}px`
    // Not yet shown, so it is measured off screen first.
    pop.style.left = '-9999px'
    pop.style.display = 'grid'
    const wide = pop.offsetWidth
    pop.style.display = ''
    const middle = left + width / 2
    const from = Math.min(Math.max(8, middle - wide / 2), innerWidth - wide - 8)
    pop.style.left = `${from}px`
    // It grows from, and shrinks back into, the button.
    pop.style.transformOrigin = `${middle - from}px 100%`
  })
  return {
    /** A moment to see the choice light up, then back into the button. */
    glideAway(pause = 300) {
      setTimeout(() => {
        pop.classList.add('leaving')
        setTimeout(() => {
          pop.hidePopover()
          pop.classList.remove('leaving')
        }, 320)
      }, pause)
    },
  }
}
