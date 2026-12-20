import { byId } from './dom.ts'
import type { Heading } from './heading.ts'
import type { Switcher } from './views/switcher.ts'

/** How long to wait for a compass before saying there isn't one. Milliseconds. */
const PATIENCE = 3500

/**
 * The compass button. It shows where north is, and flips between the way the
 * user faces and the map's normal way up.
 */
export function setUpCompass(views: Switcher, heading: Heading, follow: () => void, notice: (text: string) => void) {
  const button = byId('compass')
  const needle = byId('needle')

  const label = () => {
    button.setAttribute('aria-pressed', String(views.turned === 'facing'))
    button.setAttribute('aria-label', views.turned === 'upright' ? 'Turn the map the way I face' : 'Turn the map back to normal')
  }
  const sayFor = (text: string) => {
    notice(text)
    setTimeout(() => notice(''), 6000)
  }

  button.addEventListener('click', async () => {
    if (views.turned !== 'upright') {
      views.straighten()
      return label()
    }
    const asked = await heading.ask()
    if (!asked.ok && heading.now() === null) {
      return sayFor(
        asked.reason === 'denied'
          ? 'The compass is blocked. Close the app fully, reopen it and tap Allow when asked.'
          : 'This device has no compass.',
      )
    }
    follow()
    views.face()
    label()
    setTimeout(() => {
      if (views.turned === 'facing' && heading.now() === null) sayFor('No compass reading yet. Move your phone in a figure of eight.')
    }, PATIENCE)
  })

  views.onTurn((north) => {
    needle.style.transform = `rotate(${north}deg)`
    label()
  })
}
