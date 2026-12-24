import { byId } from './dom.ts'
import { t } from './i18n.ts'
import type { Heading } from './heading.ts'
import type { Switcher } from './views/switcher.ts'

/** How long to wait for a compass before saying there isn't one. Milliseconds. */
const PATIENCE = 3500

/**
 * The compass button. It shows where north is, and flips between the way the
 * user faces and the map's normal way up. If they had turned the map by hand, it
 * flips between that and the normal way up instead, until they move the map again.
 */
export function setUpCompass(views: Switcher, heading: Heading, follow: () => void, say: (text: string) => void) {
  const button = byId('compass')
  const needle = byId('needle')
  const letter = needle.querySelector('text')!

  const label = () => {
    button.setAttribute('aria-pressed', String(views.turned === 'facing'))
    button.setAttribute('aria-label', t(views.turned !== 'upright' ? 'Turn the map back to normal' : views.canTurnBack ? 'Turn the map back to how I had it' : 'Turn the map the way I face'))
  }

  button.addEventListener('click', async () => {
    if (views.turned !== 'upright') {
      views.straighten()
      return label()
    }
    if (views.canTurnBack) {
      views.turnBack()
      return label()
    }
    const asked = await heading.ask()
    if (!asked.ok && heading.now() === null) {
      return say(
        t(
          asked.reason === 'denied'
            ? 'The compass is blocked. Close the app fully, reopen it and tap Allow when asked.'
            : 'This device has no compass.',
        ),
      )
    }
    follow()
    views.face()
    label()
    setTimeout(() => {
      if (views.turned === 'facing' && heading.now() === null) say(t('No compass reading yet. Move your phone in a figure of eight.'))
    }, PATIENCE)
  })

  views.onTurn((north) => {
    needle.style.transform = `rotate(${north}deg)`
    // The dial turns; the N in its middle stays the right way up.
    letter.setAttribute('transform', `rotate(${-north} 20 20)`)
    label()
  })
}
