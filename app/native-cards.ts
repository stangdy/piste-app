import { toCard, type Part, type Piece } from '../core/card.ts'
import { byId, setPanelTop } from './dom.ts'
import { mode } from './mode.ts'
import type { CardEvent, Platform } from './platform/types.ts'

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
  const ABOVE = '#controls, .map.inset, #side'
  const ATTRS = ['aria-label', 'aria-pressed', 'role', 'type', 'min', 'max', 'step', 'data-card', 'data-symbol', 'data-tone', 'data-chart']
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
    // Words with colour marks among them, as a route's runs: each mark is a `.sign`, coloured by --sign.
    if ((part.tag === 'p' || part.tag === 'li') && element.querySelector('.sign')) {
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
      part.pieces = pieces
    }
    if (element instanceof HTMLInputElement) {
      part.attrs['value'] = element.value
      part.checked = element.checked
    }
    const colour = colourOf(element)
    if (colour && element.tagName === 'BUTTON') part.colour = colour
    const pops = element.getAttribute('popovertarget')
    const menu = pops ? document.getElementById(pops) : null
    if (menu) part.menu = read(menu, true) ?? undefined
    return part
  }

  /** The card for now, as last sent, and which card it was. */
  let sent = ''
  let sentName = ''
  /** A new card makes the panel grow or shrink; once it has settled, the map fits what the card is about into the room left. */
  let refit = false
  let settling: ReturnType<typeof setTimeout> | undefined
  let shown = true
  const send = () => {
    const holder = byId(CARDS[mode()] ?? 'browse')
    const part = read(holder)
    if (!part) return
    const card = toCard(mode(), part, document.body.classList.contains('gloves'))
    const json = JSON.stringify(card)
    if (json === sent) return
    sent = json
    if (card.name !== sentName) refit = true
    sentName = card.name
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
  for (const id of ['difficulty-pop', 'pins-pop']) new MutationObserver(soon).observe(byId(id), watch)
  new MutationObserver(soon).observe(document.body, { attributes: true, attributeFilter: ['data-mode', 'class'] })

  // A panel on the page, such as the menu, comes up over the map: the phone's panel steps aside for it.
  const dialogs = [...document.querySelectorAll('dialog')]
  const step = () => {
    const open = dialogs.some((dialog) => dialog.open)
    if (open === !shown) return
    shown = !open
    if (shown) {
      sent = ''
      send()
    } else cards.hide()
  }
  for (const dialog of dialogs) new MutationObserver(step).observe(dialog, { attributes: true, attributeFilter: ['open'] })

  cards.listen((event: CardEvent) => {
    if (event.type === 'top') {
      setPanelTop(event.top)
      // Set on the few things that sit above the panel, not the whole page, so each move is quick to draw.
      const height = `${Math.max(0, innerHeight - event.top)}px`
      for (const element of document.querySelectorAll<HTMLElement>(ABOVE)) element.style.setProperty('--sheet', height)
      clearTimeout(settling)
      settling = setTimeout(() => {
        if (!refit) return
        refit = false
        dispatchEvent(new Event('panelsettled'))
      }, 150)
      return
    }
    const element = found(event.id)
    if (!element) return
    if (event.type === 'tap') element.click()
    // A chart, or anything else that isn't a form control, hears what was picked as an event.
    else if (!(element instanceof HTMLInputElement)) element.dispatchEvent(new CustomEvent('cardchange', { detail: event.value }))
    else {
      if (element.type === 'checkbox') element.checked = event.value === 1
      else element.value = String(event.value)
      element.dispatchEvent(new Event('input', { bubbles: true }))
      element.dispatchEvent(new Event('change', { bubbles: true }))
    }
  })
  send()
}
