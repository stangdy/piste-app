import { MOST_WORDS, readProblem, type Problem } from '../core/problem.ts'
import type { ResortPack } from '../core/resort.ts'
import type { Fix } from '../core/types.ts'
import { byId } from './dom.ts'
import { locale, t } from './i18n.ts'
import { mode } from './mode.ts'
import type { Platform } from './platform/types.ts'
import { load } from './saved.ts'

/** The last few things that went wrong, as the browser noticed them. */
const errors: string[] = []
const noted = (what: unknown) => {
  const words = what instanceof Error ? `${what.message} ${what.stack?.split('\n')[1]?.trim() ?? ''}` : String(what)
  errors.push(words.slice(0, 400))
  if (errors.length > 5) errors.shift()
}
addEventListener('error', (event) => noted(event.error ?? event.message))
addEventListener('unhandledrejection', (event) => noted(event.reason))

const isWaiting = (value: unknown): value is Problem[] => Array.isArray(value) && value.every((each) => readProblem(each) !== null)
/** No more than this many wait for signal. */
const MOST_WAITING = 10
const hex = (bytes: number) => Array.from(crypto.getRandomValues(new Uint8Array(bytes)), (byte) => byte.toString(16).padStart(2, '0')).join('')

interface Surroundings {
  platform: Platform
  pack: ResortPack
  /** Where they truly are. */
  real: () => Fix | null
  version: string
  say: (text: string, symbol?: string) => void
}

/**
 * Tells whoever makes the app what went wrong. Written without signal, it waits on the phone and goes later.
 * Where they are, and a picture of the screen, go only if they choose to add them.
 */
export async function setUpReport({ platform, pack, real, version, say }: Surroundings) {
  const waiting = await load<Problem[]>(platform, 'reports', [], isWaiting)
  const dialog = byId('report') as HTMLDialogElement
  const text = byId('report-text') as HTMLTextAreaElement
  const withPlace = byId('report-place') as HTMLInputElement
  const withPicture = byId('report-picture') as HTMLInputElement
  const note = byId('report-note')
  text.maxLength = MOST_WORDS
  let online = false
  let picture: string | null = null

  const address = `${import.meta.env.VITE_RELAY ?? import.meta.env.BASE_URL}api/reports`
  let sending = false
  /** Sends what is waiting, oldest first, for as long as it works. True if nothing is left. */
  const send = async (): Promise<boolean> => {
    if (sending || !online) return waiting.get().length === 0
    sending = true
    try {
      for (const problem of waiting.get()) {
        const response = await fetch(address, { method: 'POST', body: JSON.stringify(problem), headers: { 'content-type': 'application/json' }, cache: 'no-store' })
        // Never wanted, however often it is sent.
        if (!response.ok && response.status !== 400) break
        await waiting.set(waiting.get().filter(({ id }) => id !== problem.id))
      }
    } catch {
      // No signal after all: it waits.
    }
    sending = false
    return waiting.get().length === 0
  }
  platform.connectivity.watch((now) => {
    online = now
    void send()
  })

  byId('open-report').addEventListener('click', async () => {
    ;(byId('about') as HTMLDialogElement).close()
    note.textContent = ''
    withPlace.checked = withPicture.checked = false
    byId('report-place-line').hidden = real() === null
    byId('report-picture-line').hidden = byId('report-picture-note').hidden = true
    // The map as it is now, before anything covers it: kept on the phone, and gone unless it is added.
    picture = (await platform.device.picture?.()) ?? null
    byId('report-picture-line').hidden = byId('report-picture-note').hidden = picture === null
    dialog.showModal()
  })
  dialog.addEventListener('close', () => (picture = null))

  byId('report-send').addEventListener('click', async () => {
    if (!text.value.trim()) {
      note.textContent = t('Say what went wrong first.')
      return text.focus()
    }
    const fix = withPlace.checked ? real() : null
    const problem: Problem = {
      id: hex(8),
      text: text.value,
      written: Date.now(),
      about: {
        version,
        device: platform.device.describe(),
        resort: pack.id,
        language: locale(),
        showing: mode(),
        map: [...document.querySelectorAll('#side [aria-pressed="true"]')].map((each) => each.getAttribute('aria-label') ?? each.textContent?.trim()).join(', '),
        screen: `${innerWidth}x${innerHeight}`,
        signal: online ? 'yes' : 'no',
      },
      errors: [...errors],
      ...(fix && { at: { lat: fix.lat, lon: fix.lon } }),
      ...(withPicture.checked && picture && { picture }),
    }
    const kept = await waiting.set([...waiting.get(), problem].slice(-MOST_WAITING))
    const gone = await send()
    if (!gone && !kept) return void (note.textContent = t('This phone couldn’t keep your report. Try again with signal.'))
    text.value = ''
    dialog.close()
    say(t(gone ? 'Report sent. Thank you.' : 'Report saved. It goes when you have signal.'), 'checkmark.circle.fill')
  })
}
