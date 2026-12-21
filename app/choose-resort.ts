import { readPin } from '../core/pin-link.ts'
import { byId } from './dom.ts'
import type { Platform } from './platform/types.ts'
import { catalog } from './resorts.ts'
import { load } from './saved.ts'

const KEY = 'resort'
const known = (id: unknown): id is string => typeof id === 'string' && catalog.some((resort) => resort.id === id)
const isChoice = (value: unknown): value is string | null => value === null || known(value)

/** Fills the list of resorts, and calls back with the one tapped. */
function fill(current: string | null, onChoose: (id: string) => void) {
  byId('resort-list').replaceChildren(
    ...catalog.map(({ id, name, picture }) => {
      const button = document.createElement('button')
      button.type = 'button'
      button.className = 'resort'
      button.setAttribute('aria-current', String(id === current))
      if (picture) {
        const image = document.createElement('img')
        image.src = picture
        image.alt = ''
        button.append(image)
      }
      const words = document.createElement('span')
      const title = document.createElement('b')
      title.textContent = name
      words.append(title)
      if (id === current) {
        const note = document.createElement('small')
        note.textContent = 'You’re here'
        words.append(note)
      }
      button.append(words)
      button.addEventListener('click', () => onChoose(id))
      return button
    }),
  )
}

/**
 * Which resort to show. The first time, they choose; after that, the one they chose last.
 * A link to a pin in a resort opens that resort.
 */
export async function chooseResort(platform: Platform): Promise<{ id: string; change: () => void }> {
  const saved = await load<string | null>(platform, KEY, null, isChoice)
  const dialog = byId('resorts') as HTMLDialogElement
  const linked = readPin(location.hash)?.resort
  if (known(linked) && linked !== saved.get()) await saved.set(linked)

  let id = saved.get()
  if (!id) {
    // Nothing to go back to yet, so it can't be closed.
    byId('resorts-close').hidden = true
    dialog.addEventListener('cancel', (event) => event.preventDefault())
    id = await new Promise<string>((resolve) => {
      let chosen = false
      fill(null, (choice) => {
        chosen = true
        resolve(choice)
      })
      // Browsers may close it anyway, on a second press of Escape or the back gesture: it comes straight back.
      const stay = () => {
        if (chosen) return dialog.removeEventListener('close', stay)
        // Not while it is still closing.
        setTimeout(() => !chosen && !dialog.open && dialog.showModal(), 0)
      }
      dialog.addEventListener('close', stay)
      dialog.showModal()
    })
    await saved.set(id)
    dialog.close()
    byId('resorts-close').hidden = false
  }
  const current = id
  return {
    id: current,
    /** From the menu: another resort starts the app afresh with it. */
    change() {
      ;(byId('about') as HTMLDialogElement).close()
      fill(current, async (chosen) => {
        if (chosen === current) return dialog.close()
        await saved.set(chosen)
        location.reload()
      })
      dialog.showModal()
    },
  }
}
