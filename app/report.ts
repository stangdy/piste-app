import { isMine, isNews, KEEP_PROBLEM, MOST_ASKED, MOST_WORDS, readProblem, withAnswers, type Mine, type Problem, type State } from '../core/problem.ts'
import type { ResortPack } from '../core/resort.ts'
import type { Fix } from '../core/types.ts'
import { byId } from './dom.ts'
import { en, locale, t } from './i18n.ts'
import { mode } from './mode.ts'
import type { Platform } from './platform/types.ts'
import { remind } from './reminders.ts'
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
/** No more often than this, unless they open the list. Milliseconds. */
const ASK_AGAIN = 5 * 60_000
const AMBER = '#ff9f0a'
const RED = '#ff3b30'
/** How far a report has got, in words, with its symbol and colour. */
const STAGES: Record<State | 'waiting' | 'sent', [words: string, symbol: string, colour: string]> = {
  waiting: [en('Waiting to send'), 'clock.fill', AMBER],
  // Gone from the phone; the other end hasn't yet said that it has it.
  sent: [en('Sent'), 'paperplane.fill', '#0a84ff'],
  received: [en('Received'), 'tray.and.arrow.down.fill', '#0a84ff'],
  looking: [en('In review'), 'eye.fill', '#5e5ce6'],
  fixed: [en('Resolved'), 'checkmark', '#34c759'],
  closed: [en('Closed'), 'tray.full.fill', '#8e8e93'],
}
/** What a report says of itself until someone has written a reply, so that it never looks unheard. */
const RESPONSES: Record<State | 'waiting' | 'sent', string> = {
  waiting: en('Your report is safe on this phone. It goes when you have signal.'),
  sent: en('Thanks. Your report is on its way to us.'),
  received: en('Thanks, we have your report. We haven’t looked at it yet.'),
  looking: en('Thanks, we’re looking into this.'),
  fixed: en('This is fixed in the newest version. Thanks for telling us.'),
  closed: en('We’ve looked at this and there’s nothing to change. Thanks for telling us.'),
}
const reached = ({ sent, answer }: Mine) => (sent ? (answer?.state ?? 'sent') : 'waiting')
const stageOf = (mine: Mine) => STAGES[reached(mine)]
const remembered = ({ id, text, written }: Problem): Mine => ({ id, text, written, sent: false, answer: null, seen: 0 })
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
 * The phone remembers what it sent, and asks after those alone: how far each has got, and any reply.
 */
export async function setUpReport({ platform, pack, real, version, say }: Surroundings) {
  const waiting = await load<Problem[]>(platform, 'reports', [], isWaiting)
  const mine = await load<Mine[]>(platform, 'my-reports', [], isMine)
  // As long as they are kept at the other end. One already waiting from before there was a list joins it.
  const known = mine.get().filter(({ written }) => Date.now() - written < KEEP_PROBLEM)
  const missing = waiting.get().filter(({ id }) => !known.some((each) => each.id === id))
  if (missing.length > 0 || known.length < mine.get().length) await mine.set([...known, ...missing.map(remembered)])
  const list = byId('reports') as HTMLDialogElement
  const about = byId('report-about') as HTMLDialogElement
  const menu = byId('about') as HTMLDialogElement
  const dialog = byId('report') as HTMLDialogElement
  const text = byId('report-text') as HTMLTextAreaElement
  const withPlace = byId('report-place') as HTMLInputElement
  const withPicture = byId('report-picture') as HTMLInputElement
  const note = byId('report-note')
  text.maxLength = MOST_WORDS
  let online = false
  let picture: string | null = null
  let writing = false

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
        await mine.set(mine.get().flatMap((each) => (each.id !== problem.id ? [each] : response.ok ? [{ ...each, sent: true }] : [])))
      }
    } catch {
      // No signal after all: it waits.
    }
    sending = false
    show()
    return waiting.get().length === 0
  }

  let asked = -Infinity
  /** Asks how the ones that were sent are getting on. Nothing is asked by a phone that has sent none. */
  const ask = async (now = false) => {
    const sent = mine.get().filter((each) => each.sent).slice(-MOST_ASKED)
    if (!online || sent.length === 0 || (!now && Date.now() - asked < ASK_AGAIN)) return
    asked = Date.now()
    try {
      const response = await fetch(`${address}/status`, { method: 'POST', body: JSON.stringify({ ids: sent.map(({ id }) => id) }), headers: { 'content-type': 'application/json' }, cache: 'no-store' })
      if (!response.ok) return
      const { answers } = (await response.json()) as { answers?: unknown }
      const next = withAnswers(mine.get(), answers)
      if (JSON.stringify(next) !== JSON.stringify(mine.get())) await mine.set(next)
      show()
    } catch {
      // No signal: what is known already stays.
    }
  }

  /** The list, the line in the menu, and the reminder on the menu button. */
  const show = () => {
    const news = mine.get().filter(isNews).length
    const unsent = mine.get().some(({ sent }) => !sent)
    remind('report', news > 0 ? { colour: RED, count: news } : unsent ? { colour: AMBER } : null)
    const open = byId('open-report')
    open.replaceChildren(t('Report a problem'))
    if (news > 0 || unsent) {
      const mark = document.createElement('mark')
      mark.dataset['tone'] = news > 0 ? 'news' : 'waiting'
      mark.textContent = news > 0 ? t('{count} new', { count: news }) : t('Waiting to send')
      open.append(mark)
    }
    byId('report-list').replaceChildren(
      ...[...mine.get()].reverse().map((each) => {
        const [words, symbol, colour] = stageOf(each)
        const item = document.createElement('li')
        const button = document.createElement('button')
        button.type = 'button'
        button.className = 'plain'
        button.id = `report-${each.id}`
        button.dataset['symbol'] = symbol
        button.style.setProperty('--badge', colour)
        button.dataset['colour'] = colour
        const said = document.createElement('b')
        said.textContent = each.text.replace(/\s+/g, ' ').slice(0, 100)
        const stage = document.createElement('small')
        stage.textContent = `${t('Status: {status}', { status: t(words) })} · ${dayOf(each.written)}`
        button.append(said, stage)
        if (isNews(each)) {
          const mark = document.createElement('mark')
          mark.dataset['tone'] = 'news'
          mark.textContent = t('New')
          button.append(mark)
        }
        button.addEventListener('click', () => void read(each.id))
        item.append(button)
        return item
      }),
    )
  }
  const momentOf = (time: number) => new Date(time).toLocaleString(locale(), { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
  const dayOf = (time: number) => new Date(time).toLocaleDateString(locale(), { day: 'numeric', month: 'short' })

  /** One report, with any reply. Looking at it is what makes it no longer new. */
  const read = async (id: string) => {
    const each = mine.get().find((one) => one.id === id)
    if (!each) return
    const [words, symbol, colour] = stageOf(each)
    byId('report-state').textContent = t('Status: {status}', { status: t(words) })
    // The same picture as beside it in the list.
    Object.assign(byId('report-stage').dataset, { symbol, colour })
    // Every step it has been through, and when. By the phone's clock until it left, then by the service's.
    const steps: [keyof typeof STAGES, number][] = each.sent
      ? [['sent', each.written], ...(each.answer?.steps ?? (each.answer ? [each.answer] : [])).map(({ state, at }): [State, number] => [state, at])]
      : []
    const last = steps.at(-1)
    byId('report-when').textContent = last ? momentOf(last[1]) : t('Written {date}', { date: dayOf(each.written) })
    byId('report-steps').hidden = steps.length === 0
    byId('report-steps').replaceChildren(
      ...steps.map(([stage, at]) => {
        const [name, picture, tint] = STAGES[stage]
        const step = document.createElement('div')
        Object.assign(step.dataset, { symbol: picture, colour: tint })
        const title = document.createElement('h2')
        title.textContent = t(name)
        const when = document.createElement('p')
        when.className = 'status'
        when.textContent = momentOf(at)
        step.append(title, when)
        return step
      }),
    )
    for (const fact of about.querySelectorAll<HTMLElement>('[data-colour]')) fact.style.setProperty('--badge', fact.dataset['colour']!)
    byId('report-reply').textContent = each.answer?.reply ?? t(RESPONSES[reached(each)])
    byId('report-said').textContent = each.text
    list.close()
    about.showModal()
    if (!isNews(each)) return
    await mine.set(mine.get().map((one) => (one.id === id ? { ...one, seen: one.answer?.at ?? 0 } : one)))
    show()
  }

  show()
  platform.connectivity.watch((now) => {
    online = now
    void send().then(() => ask())
  })
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') void send().then(() => ask())
  })

  const openList = () => {
    list.showModal()
    void send().then(() => ask(true))
  }
  byId('open-report').addEventListener('click', () => {
    menu.close()
    if (mine.get().length > 0) openList()
    else void write()
  })
  // Back is to the page before, with anything half written kept; closing is to the map.
  byId('reports-back').addEventListener('click', () => {
    list.close()
    menu.showModal()
  })
  byId('report-about-back').addEventListener('click', () => {
    about.close()
    openList()
  })
  byId('report-back').addEventListener('click', () => {
    dialog.close()
    if (mine.get().length > 0) openList()
    else menu.showModal()
  })
  byId('report-new').addEventListener('click', () => {
    list.close()
    void write()
  })

  const write = async () => {
    note.textContent = ''
    withPlace.checked = withPicture.checked = false
    byId('report-place-line').hidden = real() === null
    byId('report-picture-line').hidden = byId('report-picture-note').hidden = true
    // The map as it is now, before anything covers it: kept on the phone, and gone unless it is added.
    picture = (await platform.device.picture?.()) ?? null
    byId('report-picture-line').hidden = byId('report-picture-note').hidden = picture === null
    dialog.showModal()
  }
  dialog.addEventListener('close', () => (picture = null))

  byId('report-send').addEventListener('click', async () => {
    if (!text.value.trim()) {
      note.textContent = t('Say what went wrong first.')
      return text.focus()
    }
    // Two quick taps are one report.
    if (writing) return
    writing = true
    const fix = withPlace.checked ? real() : null
    const problem: Problem = {
      id: hex(8),
      text: text.value,
      written: Date.now(),
      about: {
        version,
        device: await platform.device.describe(),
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
    // One pushed out by newer ones will never go, so it isn't shown as waiting.
    await mine.set([...mine.get(), remembered(problem)].filter((each) => each.sent || waiting.get().some(({ id }) => id === each.id)))
    const gone = await send()
    writing = false
    show()
    if (!gone && !kept) return void (note.textContent = t('This phone couldn’t keep your report. Try again with signal.'))
    text.value = ''
    dialog.close()
    say(t(gone ? 'Report sent. Thank you.' : 'Report saved. It goes when you have signal.'), 'checkmark.circle.fill')
  })
}
