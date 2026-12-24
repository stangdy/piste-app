import { stops, toCard, type Part, type Piece } from '../core/card.ts'
import { byId, setPanelComing, setPanelTop } from './dom.ts'
import { mode } from './mode.ts'
import type { Banner, CardEvent, Controls, Credit, Notices, Place, Platform } from './platform/types.ts'

/** Each card's part of the page, by what the screen is for. */
const CARDS: Record<string, string> = { browse: 'browse', aim: 'aim-card', pin: 'pin-card', line: 'line', preview: 'preview', navigate: 'trip' }

/**
 * Where the phone has its own sliding panel, as on iPhones, the cards along the bottom are shown
 * in it rather than on the page. Each card is still written once, on the page, which stays hidden;
 * what it shows is read from there whenever it changes, and the panel's taps press its buttons.
 */
export function useNativeCards(platform: Platform): void {
  const cards = platform.cards
  if (!cards) return
  document.body.classList.add('native-cards')
  const sheet = byId('sheet')

  /** Elements named in what was sent, so that taps can find them. Those without an id are given one. */
  const named = new WeakMap<Element, string>()
  let count = 0
  const nameOf = (element: Element) => {
    if (element.id) return element.id
    let name = named.get(element)
    if (!name) {
      name = `card-part-${++count}`
      named.set(element, name)
      element.setAttribute('data-card-id', name)
    }
    return name
  }
  const found = (id: string) => document.getElementById(id) ?? document.querySelector<HTMLElement>(`[data-card-id="${id}"]`)

  /** What sits above the panel and moves with it. */
  const ABOVE = '#controls, #side'
  const ATTRS = ['aria-label', 'aria-pressed', 'aria-current', 'role', 'type', 'min', 'max', 'step', 'placeholder', 'autocapitalize', 'data-card', 'data-sheet', 'data-symbol', 'data-tone', 'data-chart', 'data-track', 'data-badge', 'data-badge-text', 'data-swipe']

  /** Pictures, as `data:` addresses for the phone to draw, by their address on the page. Fetched once, then sent again. */
  const pictures = new Map<string, string | null>()
  const pictureOf = (element: Element): string | undefined => {
    const address =
      element instanceof HTMLImageElement ? element.currentSrc || element.src : element.classList.contains('picture') ? /url\("?([^")]+)"?\)/.exec(getComputedStyle(element).backgroundImage)?.[1] : undefined
    if (!address) return undefined
    if (address.startsWith('data:')) return address
    const known = pictures.get(address)
    if (known !== undefined) return known ?? undefined
    pictures.set(address, null)
    void fetch(address)
      .then((response) => response.blob())
      .then(
        (blob) =>
          new Promise<string>((done) => {
            const reader = new FileReader()
            reader.onload = () => done(String(reader.result))
            reader.readAsDataURL(blob)
          }),
      )
      .then((data) => {
        pictures.set(address, data)
        resend()
      })
      .catch(() => {})
    return undefined
  }
  /** The colour a mark is filled with, as #rrggbb. */
  const hexOf = (mark: Element) => {
    const [r = 0, g = 0, b = 0, a = 1] = (getComputedStyle(mark).backgroundColor.match(/[\d.]+/g) ?? []).map(Number)
    if (a === 0) return undefined
    return `#${[r, g, b].map((value) => Math.round(value).toString(16).padStart(2, '0')).join('')}`
  }
  const colourOf = (element: Element) => {
    const mark = element.querySelector('.disc, .dot')
    return mark ? hexOf(mark) : undefined
  }

  /** Words and colour marks in order: each mark is a `.sign`, coloured by --sign. */
  const piecesOf = (element: Element): Piece[] => {
    const pieces: Piece[] = []
    const walk = (node: Node) => {
      for (const child of node.childNodes) {
        if (child instanceof Element && child.classList.contains('sign')) {
          const mark = hexOf(child)
          if (mark) pieces.push({ mark, ...((child as HTMLElement).dataset['kind'] === 'lift' && { square: true }) })
        } else if (child instanceof Element) walk(child)
        else if (child.nodeType === Node.TEXT_NODE && child.textContent) {
          const last = pieces.at(-1)
          if (last && 'text' in last) last.text += child.textContent
          else pieces.push({ text: child.textContent })
        }
      }
    }
    walk(element)
    return pieces
  }

  /** As much of an element as a card needs; `all` takes in what can't be seen, as in a closed menu. */
  const read = (element: Element, all = false): Part | null => {
    if (element instanceof HTMLElement && element.hidden) return null
    if (!all && !element.checkVisibility()) return null
    const attrs: Record<string, string> = {}
    for (const name of ATTRS) {
      const value = element.getAttribute(name)
      if (value !== null) attrs[name] = value
    }
    const part: Part = {
      tag: element.tagName.toLowerCase(),
      id: nameOf(element),
      classes: [...element.classList],
      text: (element.textContent ?? '').replace(/\s+/g, ' ').trim(),
      attrs,
      children: [...element.children].flatMap((child) => read(child, all) ?? []),
    }
    // Words with colour marks among them, as a route's runs.
    if ((part.tag === 'p' || part.tag === 'li') && element.querySelector('.sign')) part.pieces = piecesOf(element)
    const picture = pictureOf(element)
    if (picture) part.image = picture
    if (element instanceof HTMLTextAreaElement) part.attrs['value'] = element.value
    if (element instanceof HTMLInputElement) {
      part.attrs['value'] = element.value
      part.checked = element.checked
    }
    const colour = element.getAttribute('data-colour') ?? colourOf(element)
    if (colour && (element.tagName === 'BUTTON' || element.hasAttribute('data-colour'))) part.colour = colour
    const pops = element.getAttribute('popovertarget')
    const menu = pops ? document.getElementById(pops) : null
    if (menu) part.menu = read(menu, true) ?? undefined
    return part
  }

  /** The card for now, as last sent, and which card it was. */
  let sent = ''
  let sentAbout = ''
  /** What the card is about: another run's is a new card, though it looks alike, and opens to its usual height. */
  const about = () => {
    const named = ['line', 'preview'].includes(mode()) ? byId(CARDS[mode()]!).querySelector('.heading')?.textContent : null
    return named ? `${mode()}:${named.replace(/\s+/g, ' ').trim()}` : mode()
  }
  /** A new card makes the panel grow or shrink; once it has settled, the map fits what the card is about into the room left. */
  let refit = false
  let settling: ReturnType<typeof setTimeout> | undefined
  let lastTop: number | null = null
  const settled = () => {
    if (!refit) return
    refit = false
    // Framed already for where it was going to stop: only again if it stopped somewhere else.
    const near = predicted !== null && lastTop !== null && Math.abs(lastTop - predicted) < 40
    predicted = null
    if (!near) dispatchEvent(new Event('panelsettled'))
  }
  // Nothing of the phone's shows until the page says so (see step), not over the opening logo.
  let shown = false
  // A card for another mode is on its way: a long one opens to just under half the screen (as
  // CardPanelPlugin.swift's half way, less the home bar's gap), which is where most are seen.
  let predicted: number | null = null
  setPanelComing(() => {
    if (!shown || mode() === 'browse' || (about() === sentAbout && !refit)) return null
    predicted = innerHeight * 0.55 - 30
    return predicted
  })
  const send = () => {
    const holder = byId(CARDS[mode()] ?? 'browse')
    const part = read(holder)
    if (!part) return
    const card = { ...toCard(mode(), part, document.body.classList.contains('gloves')), about: about() }
    const json = JSON.stringify(card)
    if (json === sent) return
    sent = json
    if (card.about !== sentAbout) {
      refit = true
      // Framed once the panel stops moving; or soon, if it doesn't move at all.
      clearTimeout(settling)
      settling = setTimeout(settled, 400)
    }
    sentAbout = card.about
    cards.show(card)
  }
  let queued = false
  const soon = () => {
    if (queued) return
    queued = true
    requestAnimationFrame(() => {
      queued = false
      if (shown) send()
    })
  }
  const watch = { subtree: true, childList: true, characterData: true, attributes: true }
  new MutationObserver(soon).observe(sheet, watch)
  for (const id of ['pins-pop', 'pace-pop']) new MutationObserver(soon).observe(byId(id), watch)
  new MutationObserver(soon).observe(document.body, { attributes: true, attributeFilter: ['data-mode', 'class'] })

  // A panel on the page, such as the menu, opens as the phone's own sheet over the panel, drawn the same way
  // from the page's dialog, which stays hidden. One marked `data-card="web"` stays on the page, and the
  // phone's panel steps aside for it.
  // A sheet left up from before the page last loaded, as after switching resort or language, which reload
  // it: the phone's sheet isn't part of the page, so it would stay, showing what was.
  cards.dismiss()
  const dialogs = [...document.querySelectorAll('dialog')]
  let up: HTMLDialogElement | null = null
  let upSent = ''
  const sendSheet = () => {
    if (!up) return
    const part = read(up)
    if (!part) return
    const card = toCard(up.id, part, document.body.classList.contains('gloves'))
    const json = JSON.stringify(card)
    if (json === upSent) return
    upSent = json
    cards.present(card)
  }
  const step = () => {
    const open = dialogs.filter((dialog) => dialog.open)
    // Also while the opening logo still covers the page: the panel slides up once the map is there.
    const web = open.some((dialog) => dialog.dataset['card'] === 'web') || veiled()
    const native = web ? null : (open.at(-1) ?? null)
    for (const dialog of dialogs) dialog.classList.toggle('native-sheet', dialog === native)
    if (native !== up) {
      // A sheet closed by choosing something the panel then shows fades into it, rather than sliding away.
      const fade = up?.dataset['leave'] === 'fade'
      if (up) delete up.dataset['leave']
      up = native
      upSent = ''
      if (native) sendSheet()
      else cards.dismiss(fade)
    }
    if (web === !shown) return
    shown = !web
    sendCredit()
    soonControls()
    soonBanner()
    soonNotices()
    if (shown) {
      sent = ''
      send()
    } else cards.hide()
  }
  const veiled = () => {
    const veil = document.getElementById('veil')
    return veil !== null && !veil.classList.contains('gone')
  }
  const veil = document.getElementById('veil')
  if (veil) new MutationObserver(() => stepSoon()).observe(veil, { attributes: true, attributeFilter: ['class'] })
  // The phone draws the opening itself, over the page's, and lifts it with the page's: once the map is
  // ready, or the first-time set-up opens.
  cards.opening(false)
  const setup = document.getElementById('setup')
  const opened = () => {
    if (veiled() && !setup?.hasAttribute('open')) return false
    cards.opening(true)
    return true
  }
  if (!opened()) {
    const watch = new MutationObserver(() => opened() && watch.disconnect())
    if (veil) watch.observe(veil, { attributes: true, attributeFilter: ['class'] })
    if (setup) watch.observe(setup, { attributes: true, attributeFilter: ['open'] })
  }
  // Reloading, as on switching resort or language: the panel slides away now, and back with the new map.
  addEventListener('pagehide', () => cards.hide())
  let stepping = false
  const stepSoon = () => {
    if (stepping) return
    stepping = true
    // A menu that closes one sheet and opens another does both at once: the sheets change over once.
    queueMicrotask(() => {
      stepping = false
      step()
    })
  }
  for (const dialog of dialogs) {
    new MutationObserver(stepSoon).observe(dialog, { attributes: true, attributeFilter: ['open'] })
    new MutationObserver(() => dialog === up && soonSheet()).observe(dialog, watch)
  }
  let sheetQueued = false
  const soonSheet = () => {
    if (sheetQueued) return
    sheetQueued = true
    requestAnimationFrame(() => {
      sheetQueued = false
      sendSheet()
    })
  }
  /** A picture has come: what shows it is sent again. */
  function resend() {
    sent = ''
    upSent = ''
    soon()
    soonSheet()
  }

  // The buttons floating on the map, drawn by the phone in the same place; the page's stay, out of sight, to be read.
  const side = byId('side')
  let controlsSent = ''
  const sendControls = () => {
    const box = side.getBoundingClientRect()
    const pressed = (element: Element) => element.getAttribute('aria-pressed') === 'true'
    const buttons = [...side.querySelectorAll<HTMLButtonElement>('.stack button')]
      .filter((button) => button.checkVisibility())
      .map((button) => {
        const symbol = button.dataset['symbol']
        return {
          id: button.id,
          label: button.getAttribute('aria-label') || button.textContent!.trim(),
          ...(symbol ? { symbol: pressed(button) ? `${symbol}.fill` : symbol } : { text: button.textContent!.trim() }),
          on: pressed(button),
        }
      })
    const compass = byId('compass')
    const turn = /rotate\((-?[\d.]+)deg\)/.exec(byId('needle').style.transform)
    const state: Controls = {
      buttons,
      ...(compass.checkVisibility() && { compass: { id: 'compass', label: compass.getAttribute('aria-label') ?? '', north: Number(turn?.[1] ?? 0), on: pressed(compass) } }),
      ...(mode() === 'navigate' ? { abovePanel: 84 } : { top: Math.round(box.top) }),
      right: Math.round(innerWidth - box.right),
      big: document.body.classList.contains('gloves'),
      // Not over a screen of the page's own, such as the first-time set-up.
      hidden: !shown || !side.checkVisibility({ opacityProperty: true }) || box.width === 0,
    }
    const json = JSON.stringify(state)
    if (json === controlsSent) return
    controlsSent = json
    cards.controls(state)
  }
  let controlsQueued = false
  const soonControls = () => {
    if (controlsQueued) return
    controlsQueued = true
    requestAnimationFrame(() => {
      controlsQueued = false
      sendControls()
    })
  }
  new MutationObserver(soonControls).observe(side, { subtree: true, attributes: true, childList: true })
  new MutationObserver(soonControls).observe(document.body, { attributes: true, attributeFilter: ['data-mode', 'class'] })
  addEventListener('resize', soonControls)
  sendControls()

  // Short messages over the map, drawn by the phone as frosted capsules along the top; the page's stay, out of
  // sight, to be read. Each says what it is with a picture: data-symbol, set on the page.
  const NOTES = ['sun-bar', 'offline-badge', 'other-resort', 'message', 'notice', 'download-problem']
  /** What sits along the top above the messages: the turn banner, or where they are. */
  const ABOVE_NOTES = ['banner', 'here']
  /** Where a message's words are, when it holds more than words. */
  const WORDS: Record<string, string> = { 'other-resort': '#other-resort-text', 'sun-bar': 'p > span' }
  let placeSent = ''
  /** Where they are, drawn by the phone where the page has it. */
  const sendPlace = (right: number) => {
    const here = byId('here')
    const seen = here.checkVisibility()
    // On its way out, it stays where it was, as it was.
    const { top } = here.getBoundingClientRect()
    const state: Place = { id: 'here-open', close: { id: 'here-close', label: byId('here-close').getAttribute('aria-label') ?? '' }, words: seen ? piecesOf(byId('here-name')) : [], top: Math.round(seen ? top : 0), right, big: document.body.classList.contains('gloves'), hidden: !shown || !seen }
    const json = JSON.stringify(state)
    if (json === placeSent) return
    placeSent = json
    cards.place(state)
  }
  let noticesSent = ''
  const sendNotices = () => {
    const items: Notices['items'] = []
    for (const id of NOTES) {
      const note = byId(id)
      if (note.hidden || !note.checkVisibility()) continue
      const words = WORDS[id]
      const text = (words ? note.querySelector(words) : note)?.textContent?.trim() ?? ''
      if (!text) continue
      const tone = note.dataset['tone'] === 'warning' ? ('warning' as const) : undefined
      const actions = [...note.querySelectorAll<HTMLButtonElement>('button:not(.x)')].filter((button) => !button.hidden).map((button) => ({ id: button.id, label: button.textContent?.trim() ?? '' }))
      const close = note.querySelector<HTMLButtonElement>('button.x')
      const range = note.querySelector<HTMLInputElement>('input[type=range]')
      const track = range ? stops(range.dataset['track']) : null
      const slider = range && {
        id: range.id,
        label: range.closest('label')?.textContent?.trim() ?? '',
        min: Number(range.min),
        max: Number(range.max),
        step: Number(range.step) || 1,
        value: Number(range.value),
        ...(track && { track }),
      }
      items.push({
        id,
        text,
        symbol: note.dataset['symbol'] ?? 'info.circle.fill',
        ...(tone && { tone }),
        ...(actions.length > 0 && { actions }),
        ...(close && { close: { id: close.id, label: close.getAttribute('aria-label') ?? '' } }),
        ...(slider && { slider }),
      })
    }
    const top = Math.max(
      byId('top').getBoundingClientRect().top,
      ...ABOVE_NOTES.map((id) => byId(id)).filter((element) => element.checkVisibility()).map((element) => element.getBoundingClientRect().bottom + 8),
    )
    // Clear of the buttons down the right, where they are beside the messages.
    const side = byId('side').getBoundingClientRect()
    const right = side.width > 0 && side.top < top + 120 && byId('side').checkVisibility() ? innerWidth - side.left + 8 : 12
    sendPlace(Math.round(right))
    const state: Notices = { items, top: Math.round(top), right: Math.round(right), hidden: !shown }
    const json = JSON.stringify(state)
    if (json === noticesSent) return
    noticesSent = json
    cards.notices(state)
  }
  // Who made the map, just above the panel. The page's own would trail behind a card on the move.
  const credit = byId('map-credit')
  let creditSent = ''
  const sendCredit = () => {
    const state: Credit = { text: credit.textContent ?? '', label: credit.getAttribute('aria-label') ?? '', hidden: !shown || !credit.textContent }
    const json = JSON.stringify(state)
    if (json === creditSent) return
    creditSent = json
    cards.credit(state)
  }
  new MutationObserver(sendCredit).observe(credit, { attributes: true, childList: true, characterData: true, subtree: true })
  let noticesQueued = false
  const soonNotices = () => {
    if (noticesQueued) return
    noticesQueued = true
    requestAnimationFrame(() => {
      noticesQueued = false
      sendNotices()
    })
  }
  for (const id of [...NOTES, ...ABOVE_NOTES]) new MutationObserver(soonNotices).observe(byId(id), { subtree: true, attributes: true, childList: true, characterData: true })
  new MutationObserver(soonNotices).observe(document.body, { attributes: true, attributeFilter: ['data-mode', 'class'] })
  sendNotices()
  sendCredit()

  // The next turn, along the top, drawn by the phone; the page's stays, out of sight, to be read.
  const banner = byId('banner')
  let bannerSent = ''
  const sendBanner = () => {
    const state: Banner = {
      id: 'banner',
      way: byId('banner-way').dataset['way'] ?? 'straight',
      far: byId('banner-far').textContent ?? '',
      now: piecesOf(byId('banner-now')),
      next: piecesOf(byId('banner-next')),
      steps: [...byId('steps-list').children].slice(1, 6).map((item) => {
        const length = item.querySelector(':scope > span:not(.sign)')
        const now = piecesOf(item)
        const last = now.at(-1)
        // The length goes above, on its own.
        if (length?.textContent && last && 'text' in last) last.text = last.text.slice(0, -length.textContent.length).trim()
        return { way: (item as HTMLElement).dataset['way'] ?? 'straight', far: length?.textContent ?? '', now }
      }),
      hidden: !shown || !banner.checkVisibility(),
      big: document.body.classList.contains('gloves'),
    }
    const json = JSON.stringify(state)
    if (json === bannerSent) return
    bannerSent = json
    cards.banner(state)
  }
  let bannerQueued = false
  const soonBanner = () => {
    if (bannerQueued) return
    bannerQueued = true
    requestAnimationFrame(() => {
      bannerQueued = false
      sendBanner()
    })
  }
  new MutationObserver(soonBanner).observe(banner, { subtree: true, childList: true, characterData: true, attributes: true })
  new MutationObserver(soonBanner).observe(byId('steps-list'), { subtree: true, childList: true, characterData: true })
  new MutationObserver(soonBanner).observe(document.body, { attributes: true, attributeFilter: ['data-mode', 'class'] })
  sendBanner()

  cards.listen((event: CardEvent) => {
    if (event.type === 'top') {
      setPanelTop(event.top)
      lastTop = event.top
      // Set on the few things that sit above the panel, not the whole page, so each move is quick to draw.
      const height = `${Math.max(0, innerHeight - event.top)}px`
      for (const element of document.querySelectorAll<HTMLElement>(ABOVE)) element.style.setProperty('--sheet', height)
      clearTimeout(settling)
      settling = setTimeout(settled, 150)
      return
    }
    if (event.type === 'dismissed') {
      if (up?.open) up.close()
      return
    }
    const element = found(event.id)
    if (!element) return
    if (event.type === 'input') {
      if (!(element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement)) return
      element.value = event.value
      element.dispatchEvent(new Event('input', { bubbles: true }))
      return
    }
    if (event.type === 'tap') element.click()
    // A chart, or anything else that isn't a form control, hears what was picked as an event.
    else if (!(element instanceof HTMLInputElement)) element.dispatchEvent(new CustomEvent('cardchange', { detail: event.value }))
    else {
      if (element.type === 'checkbox') element.checked = event.value === 1
      else element.value = String(event.value)
      element.dispatchEvent(new Event('input', { bubbles: true }))
      element.dispatchEvent(new Event('change', { bubbles: true }))
    }
    // A switch's state is a property, which changes no attribute for the watchers to see: send both again,
    // or the phone's switch springs back to how it was.
    soon()
    soonSheet()
  })
  step()
}
