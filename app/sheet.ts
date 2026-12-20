import { byId } from './dom.ts'
import { mode } from './mode.ts'

/** How far a finger has to pull it. Pixels. */
const PULL = 30
/** On screens shorter than this, the map needs the room more than the shortcuts do. Pixels. */
const SHORT = 700

/** The panel along the bottom. Its handle hides and shows the shortcuts, and pulling it down closes anything else in it. */
export function setUpSheet(): void {
  const [sheet, grabber] = [byId('sheet'), byId('grabber')]
  // Things that float above it need to know how tall it is.
  new ResizeObserver(() => document.body.style.setProperty('--sheet', `${innerHeight - sheet.getBoundingClientRect().top}px`)).observe(sheet)

  const open = (on: boolean) => {
    document.body.classList.toggle('folded', !on)
    grabber.setAttribute('aria-expanded', String(on))
  }
  open(innerHeight >= SHORT)

  let from: number | null = null
  let pulled = false
  sheet.addEventListener('pointerdown', (event) => {
    pulled = false
    // Elsewhere in the panel, a finger may be scrolling or sliding along the chart.
    const { top } = sheet.getBoundingClientRect()
    from = event.clientY - top < 44 ? event.clientY : null
  })
  addEventListener('pointerup', (event) => {
    if (from === null) return
    const moved = event.clientY - from
    from = null
    if (Math.abs(moved) < PULL) return
    pulled = true
    if (mode() === 'browse') open(moved < 0)
    else if (moved > 0) sheet.querySelector<HTMLElement>(`[data-mode-of="${mode()}"] .x`)?.click()
  })
  grabber.addEventListener('click', () => {
    if (!pulled && mode() === 'browse') open(document.body.classList.contains('folded'))
  })

  for (const dialog of document.querySelectorAll('dialog')) {
    // What slides under the title would muddle it.
    dialog.addEventListener('scroll', () => dialog.classList.toggle('scrolled', dialog.scrollTop > 4))
    // A tap beside a panel closes it. Its own padding counts as the panel.
    dialog.addEventListener('click', (event) => {
      if (event.target !== dialog) return
      const { left, right, top, bottom } = dialog.getBoundingClientRect()
      const inside = event.clientX >= left && event.clientX <= right && event.clientY >= top && event.clientY <= bottom
      if (!inside) dialog.close()
    })
  }
}
