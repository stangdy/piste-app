/**
 * The standard way a card is shown in the phone's own panel. Each card is written once, as part of
 * the page; this turns what it shows into a short list of building blocks, which the panel draws
 * the same way for every card. What the blocks name by `id` is pressed or changed on the page.
 */

/** As much of a piece of the page as a card needs. Only pieces that can be seen are included. */

/** A colour along a slider's track, from 0 at the start to 1 at the end. */
export interface Stop {
  at: number
  colour: string
}

/** `data-track`: "colour place" pairs, comma apart, as "#ffc93c 0, #8f9bb3 0.4". Null if missing or unreadable. */
export function stops(text: string | undefined): Stop[] | null {
  if (!text) return null
  const read = text.split(',').map((pair) => {
    const [colour, at] = pair.trim().split(/\s+/)
    return { colour: colour ?? '', at: Number(at) }
  })
  return read.length > 0 && read.every(({ colour, at }) => /^#[0-9a-f]{6}$/i.test(colour) && at >= 0 && at <= 1) ? read : null
}
export interface Part {
  /** Lower case, such as 'p' or 'button'. */
  tag: string
  id: string
  classes: string[]
  /** All the text inside it, with spaces tidied. */
  text: string
  /** Its aria-label, `data-*` and form attributes, such as `role`, `type`, `value` and `aria-pressed`. */
  attrs: Record<string, string>
  /** For a button with a coloured disc or dot, that colour, as #rrggbb. */
  colour?: string
  /** For a switch, whether it is on. */
  checked?: boolean
  /** For words with colour marks among them, as a route's runs, the words and marks in order. */
  pieces?: Piece[]
  /** For a picture, or a box with a picture behind it, the picture, as a `data:` address. */
  image?: string
  /** For a button that opens a pop-out menu, what is in it. */
  menu?: Part
  children: Part[]
}

/** Some words, or a colour mark: a run's dot, or a lift's square. */
export type Piece = { text: string } | { mark: string; square?: boolean }

/** The first colour mark among a piece of the page's words, if it has one. */
const markOf = (part: Part | undefined): Piece | undefined => part?.pieces?.find((piece) => 'mark' in piece)

export interface Action {
  id: string
  label: string
  /** An SF Symbol, where the page names one. */
  symbol?: string
  colour?: string
  /** A small dot of this colour on its corner, as a reminder, such as maps not yet saved. */
  badge?: string
  /** A number in it, as how many are new. */
  badgeText?: string
  /** Shows only its symbol, as on the page, where it has no words of its own; `label` is for screen readers. */
  icon?: boolean
  /** A few words of its own in a circle, as a preview's speed: `face` is what shows, `label` is for screen readers. */
  face?: string
}

export interface MenuItem extends Action {
  /** The one chosen. */
  on?: boolean
  /** Shown, but greyed. */
  dim?: boolean
}

export interface Shortcut extends Action {
  menu?: MenuItem[]
}

export type ButtonStyle = 'primary' | 'secondary' | 'tinted' | 'danger'

/** Something to read: what it is, and what it says. */
export interface Fact {
  label: string
  text: string
  symbol?: string
  colour?: string
}

/** One line of a list that can be tapped, as in the phone's settings: a resort, a language, a friend. */
export interface Row extends Action {
  detail?: string
  /** A word or two in green beside its name, as "Recommended". */
  tag?: string
  /** Amber for something still to go, red for something new; green if not said. */
  tagTone?: 'waiting' | 'news'
  /** A letter in a circle, as a friend's initial. */
  letter?: string
  image?: string
  /** The one chosen: shown with a tick. */
  on?: boolean
  /** Shown red, and as a button of its own, as a call for help. */
  danger?: boolean
  /** Words on a button at the end of the line, as Allow; `done` once it has been. */
  button?: string
  done?: boolean
  /** What sliding the line right or left offers, as in Mail. */
  share?: Action
  remove?: Action
}

/** One of a few choices side by side, as 3D detail's Automatic, On and Off. Tapped by its id. */
export interface Option {
  id: string
  label: string
  on: boolean
}

export type Block =
  /** `back`: the button to the page before, if there is one. `mark`: the run's dot or the lift's square, drawn before the title, as the page shows it beside it. */
  | { type: 'title'; text: string; detail?: string; close?: string; back?: string; mark?: Piece }
  | { type: 'text'; text: string; tone: 'body' | 'secondary' | 'warning' | 'small'; pieces?: Piece[] }
  | { type: 'search'; go: Action; menu?: Action }
  | { type: 'shortcuts'; items: Shortcut[] }
  | { type: 'buttons'; items: (Action & { style: ButtonStyle; menu?: MenuItem[] })[] }
  | { type: 'figures'; items: { value: string; label: string }[] }
  | { type: 'list'; items: string[]; pieces?: (Piece[] | null)[]; details?: (string | null)[] }
  | { type: 'toggle'; id: string; label: string; on: boolean }
  | { type: 'slider'; id: string; label: string; min: number; max: number; step: number; value: number; track?: Stop[] }
  | ({ type: 'chart'; id: string } & Chart)
  | { type: 'section'; text: string }
  /** Things to read, each with a picture beside it, in a group of their own. */
  | { type: 'facts'; items: Fact[] }
  | { type: 'rows'; items: Row[]; tiles?: boolean }
  /** The two ends of a route, joined by dots, and the button that swaps them. `labels` are for screen readers. */
  | { type: 'ends'; items: Row[]; labels: string[]; swap: Action }
  | { type: 'field'; id: string; label: string; value: string; code?: boolean; long?: boolean; go?: Action & { style: ButtonStyle } }
  | { type: 'choice'; label: string; options: Option[]; note?: string }

/**
 * A chart of height along the way, as a piece of the page carries it in `data-chart`. Sliding along it
 * picks a point, by its place in `points`.
 */
export interface Chart {
  /** Metres along, and height in metres. */
  points: [number, number][]
  /** The heights at the bottom and top of the chart, which draws slopes as steep as they are. Metres. */
  floor: number
  ceiling: number
  colour: string
  /** The steepest part, metres along, from and to. */
  steep?: [number, number]
  /** Where they are on it, metres along. */
  skier?: number
  /** The point picked, by its place in `points`. */
  picked?: number
  /** Words under it: at the start, the end, and for the point picked. */
  start: string
  end: string
  read: string
}

/** A card, ready for the panel. */
export interface Card {
  /** Which card it is, so that the panel knows a new card from a changed one. */
  name: string
  blocks: Block[]
  /** Pulled down, the card closes by pressing this, as its ✕ does. */
  close?: string
  /** Bigger controls, for gloves. */
  big: boolean
  /** The whole screen, and can't be pulled away, as the first-time set-up. */
  full?: boolean
  /** Pulled up past its full height, the card presses this, as Apple Maps' search opens when its card is pulled up. */
  pull?: string
}

const has = (part: Part, name: string) => part.classes.includes(name)
const labelOf = (part: Part) => part.attrs['aria-label'] || part.text
const find = (part: Part, test: (part: Part) => boolean): Part | undefined => {
  for (const child of part.children) {
    if (test(child)) return child
    const found = find(child, test)
    if (found) return found
  }
  return undefined
}
const symbolOf = (part: Part) => part.attrs['data-symbol'] || undefined
const action = (part: Part, label = labelOf(part)): Action => ({
  id: part.id,
  label,
  ...(symbolOf(part) && { symbol: symbolOf(part) }),
  ...(part.colour && { colour: part.colour }),
  ...(part.attrs['data-badge'] && { badge: part.attrs['data-badge'] }),
  ...(part.attrs['data-badge-text'] && { badgeText: part.attrs['data-badge-text'] }),
})

/** The buttons in a pop-out menu, in order, however deep. */
function menuOf(menu: Part | undefined): MenuItem[] | undefined {
  if (!menu) return undefined
  const items: MenuItem[] = []
  const walk = (part: Part) => {
    for (const child of part.children) {
      if (child.tag === 'button') {
        items.push({
          // Shown by what it says; a colour's name, in its label, is for screen readers.
          ...action(child, child.text || labelOf(child)),
          ...(child.attrs['aria-pressed'] === 'true' && { on: true }),
          ...(has(child, 'off') && { dim: true }),
        })
      } else walk(child)
    }
  }
  walk(menu)
  return items
}

const styleOf = (part: Part): ButtonStyle =>
  part.attrs['data-tone'] === 'danger' || has(part, 'call') ? 'danger' : has(part, 'tinted') ? 'tinted' : ['plain', 'soft', 'x', 'chip', 'soft-link'].some((name) => has(part, name)) ? 'secondary' : 'primary'

function button(part: Part): Action & { style: ButtonStyle; menu?: MenuItem[] } {
  const menu = menuOf(part.menu)
  return {
    ...action(part),
    style: styleOf(part),
    ...(!part.text && symbolOf(part) && { icon: true }),
    ...(has(part, 'round') && part.text && { face: part.text }),
    ...(menu && { menu }),
  }
}

/** A line of a list, from a piece of the page that can be tapped, or holds something that can. */
function row(part: Part): Row {
  const behind = (what: string) => part.children.find((child) => child.attrs['data-swipe'] === what)
  const [share, remove] = [behind('share'), behind('remove')]
  const target = part.tag === 'button' || part.tag === 'a' ? part : (find(part, (child) => child.tag === 'button' || child.tag === 'a') ?? part)
  const named = find(part, (child) => child.tag === 'b')
  const detail = find(part, (child) => child.tag === 'small') ?? find(part, (child) => child.tag === 'span' && child.text !== '' && child !== named)
  const letter = find(part, (child) => child.tag === 'i' && child.text.length > 0 && child.text.length <= 2)
  const tag = find(part, (child) => child.tag === 'mark' && child.text !== '')
  const image = part.image ?? find(part, (child) => child.image !== undefined)?.image
  const label = (named?.text ?? (detail ? part.text.replace(detail.text, '').trim() : part.text) ?? '').replace(tag?.text ?? '', '').trim()
  const on = [part, target].some((each) => each.attrs['aria-pressed'] === 'true' || each.attrs['aria-current'] === 'true')
  // A button inside the line, with words of its own, is drawn as a button at its end.
  const inner = target !== part && target.text && !target.text.includes(label) ? target.text : undefined
  return {
    ...action(target, label || labelOf(part)),
    ...(inner && { button: inner, ...(has(target, 'done') && { done: true }) }),
    ...(detail && detail.text !== label && { detail: detail.text }),
    ...(letter && { letter: letter.text }),
    ...(tag && { tag: tag.text }),
    ...((tag?.attrs['data-tone'] === 'waiting' || tag?.attrs['data-tone'] === 'news') && { tagTone: tag.attrs['data-tone'] }),
    ...(image && { image }),
    ...(on && { on }),
    ...(styleOf(part) === 'danger' && { danger: true }),
    ...(share && { share: action(share, share.text) }),
    ...(remove && { remove: action(remove, remove.text) }),
  }
}

/** What a piece of the page shows, as blocks, in order. */
export function toBlocks(part: Part): Block[] {
  const kind = part.attrs['data-card']
  if (kind === 'skip') return []
  if (kind === 'facts') {
    const items = part.children.map((child) => ({
      label: find(child, (each) => each.tag === 'h2')?.text ?? '',
      text: find(child, (each) => each.tag === 'p')?.text ?? '',
      ...(child.attrs['data-symbol'] && { symbol: child.attrs['data-symbol'] }),
      ...(child.colour && { colour: child.colour }),
    }))
    return items.length > 0 ? [{ type: 'facts', items }] : []
  }
  if (kind === 'ends') {
    const [from, to, swap] = part.children
    return from && to && swap ? [{ type: 'ends', items: [row(from), row(to)], labels: [labelOf(from), labelOf(to)], swap: action(swap) }] : []
  }
  if (kind === 'row') return [{ type: 'rows', items: [row(part)] }]
  if (kind === 'rows' || kind === 'tiles') {
    const lines = part.children.filter((child) => child.text !== '' || child.image !== undefined || child.attrs['aria-label'])
    return lines.length > 0 ? [{ type: 'rows', items: lines.map(row), ...(kind === 'tiles' && { tiles: true }) }] : []
  }
  if (part.attrs['role'] === 'radiogroup') {
    const options: Option[] = []
    const walk = (parent: Part) => {
      for (const child of parent.children) {
        const input = child.tag === 'label' ? find(child, (each) => each.tag === 'input' && each.attrs['type'] === 'radio') : undefined
        if (input) options.push({ id: input.id, label: child.text, on: input.checked ?? false })
        else walk(child)
      }
    }
    walk(part)
    const words = part.children.filter((child) => child.tag === 'p' && child.text !== '')
    const note = words[1]?.text
    return options.length > 0 ? [{ type: 'choice', label: words[0]?.text ?? '', options, ...(note && { note }) }] : []
  }
  // A text box with its button beside it, as a group code and Join.
  const [first, second] = part.children
  if (part.children.length === 2 && first?.tag === 'input' && second?.tag === 'button') {
    const [field] = toBlocks(first)
    if (field?.type === 'field') return [{ ...field, go: { ...button(second) } }]
  }
  if (part.tag === 'input' && ['text', 'search', undefined].includes(part.attrs['type'])) {
    const label = part.attrs['placeholder'] || labelOf(part)
    return [{ type: 'field', id: part.id, label, value: part.attrs['value'] ?? '', ...(part.attrs['autocapitalize'] === 'characters' && { code: true }) }]
  }
  if (part.tag === 'textarea') return [{ type: 'field', id: part.id, label: part.attrs['placeholder'] || labelOf(part), value: part.attrs['value'] ?? '', long: true }]
  if (part.tag === 'h2' || part.tag === 'legend') return part.text ? [{ type: 'section', text: part.text }] : []
  if (part.tag === 'h1') return part.text ? [{ type: 'title', text: part.text }] : []
  if (kind === 'shortcuts') {
    const items = part.children
      .filter((child) => child.tag === 'button')
      .map((child) => {
        const menu = menuOf(child.menu)
        // The button's own words, not its longer label, as on the page.
        return { ...action(child, child.text || labelOf(child)), ...(menu && { menu }) }
      })
    return items.length > 0 ? [{ type: 'shortcuts', items }] : []
  }
  if (kind === 'search') {
    const buttons = part.children.filter((child) => child.tag === 'button')
    const go = buttons.find((child) => !has(child, 'soft')) ?? buttons[0]
    const menu = buttons.find((child) => child !== go)
    return go ? [{ type: 'search', go: action(go), ...(menu && { menu: action(menu) }) }] : []
  }
  if (has(part, 'heading')) {
    const title = find(part, (child) => has(child, 'card-title') || child.tag === 'h1')
    const detail = find(part, (child) => child.tag === 'p' && !has(child, 'card-title') && child.text !== '')
    const close = find(part, (child) => child.tag === 'button' && (has(child, 'x') || has(child, 'grab')))
    const back = find(part, (child) => child.tag === 'button' && has(child, 'back'))
    const mark = markOf(title) ?? markOf(detail)
    return title || detail
      ? [{ type: 'title', text: title?.text ?? '', ...(detail && { detail: detail.text }), ...(close && { close: close.id }), ...(back && { back: back.id }), ...(mark && { mark }) }]
      : []
  }
  if (has(part, 'card-title')) {
    const mark = markOf(part)
    return part.text ? [{ type: 'title', text: part.text, ...(mark && { mark }) }] : []
  }
  if (has(part, 'actions')) {
    const items = part.children.filter((child) => child.tag === 'button').map(button)
    return items.length > 0 ? [{ type: 'buttons', items }] : []
  }
  if (part.tag === 'button' || (part.tag === 'a' && part.text)) return [{ type: 'buttons', items: [button(part)] }]
  if (has(part, 'figure')) {
    const value = find(part, (child) => child.tag === 'b')?.text ?? ''
    const label = find(part, (child) => child.tag === 'small')?.text ?? ''
    return value ? [{ type: 'figures', items: [{ value, label }] }] : []
  }
  if (part.tag === 'p') {
    if (!part.text) return []
    const tone = part.attrs['data-tone'] === 'warning' ? 'warning' : part.attrs['data-tone'] === 'small' ? 'small' : has(part, 'status') || has(part, 'caution') ? 'secondary' : 'body'
    return [{ type: 'text', text: part.text, tone, ...(part.pieces && { pieces: part.pieces }) }]
  }
  if (part.attrs['data-chart']) {
    try {
      return [{ type: 'chart', id: part.id, ...(JSON.parse(part.attrs['data-chart']) as Chart) }]
    } catch {
      return []
    }
  }
  if (part.tag === 'dl') {
    const items: { value: string; label: string }[] = []
    let label = ''
    // Each name and figure, perhaps in a box of their own.
    const walk = (parent: Part) => {
      for (const child of parent.children) {
        if (child.tag === 'dt') label = child.text
        else if (child.tag === 'dd') items.push({ label, value: child.text })
        else walk(child)
      }
    }
    walk(part)
    return items.length > 0 ? [{ type: 'figures', items }] : []
  }
  if (part.tag === 'ul' || part.tag === 'ol') {
    const lines = part.children.filter((child) => child.tag === 'li' && child.text)
    // A figure at the end of a line, in a box of its own, as a step's length, goes to the right.
    const asides = lines.map((child) => {
      const last = child.children.at(-1)
      // Only at the very end: a run named in a sentence is in a box too.
      return last && ['span', 'small'].includes(last.tag) && last.text && last.text !== child.text && child.text.endsWith(last.text) ? last.text : null
    })
    const trim = (words: string, aside: string | null) => (aside && words.endsWith(aside) ? words.slice(0, -aside.length).trim() : words)
    const items = lines.map((child, i) => trim(child.text, asides[i]!))
    const pieces = lines.some((child) => child.pieces)
      ? lines.map((child, i) => {
          if (!child.pieces) return null
          const aside = asides[i]!
          const last = child.pieces.at(-1)
          // The words here keep their own spaces, such as the one before “m” that never breaks.
          const words = last && 'text' in last ? last.text.replace(/\s+/g, ' ').trimEnd() : ''
          if (!aside || !words.endsWith(aside)) return child.pieces
          const left = words.slice(0, -aside.length).trimEnd()
          return [...child.pieces.slice(0, -1), ...(left ? [{ text: left }] : [])]
        })
      : undefined
    const details = asides.some(Boolean) ? asides : undefined
    return items.length > 0 ? [{ type: 'list', items, ...(pieces && { pieces }), ...(details && { details }) }] : []
  }
  if (part.tag === 'label') {
    const input = find(part, (child) => child.tag === 'input')
    if (!input) return []
    const label = part.text || labelOf(input)
    if (input.attrs['type'] === 'checkbox') return [{ type: 'toggle', id: input.id, label, on: input.checked ?? false }]
    if (input.attrs['type'] === 'range') {
      const number = (name: string, otherwise: number) => {
        const value = Number(input.attrs[name])
        return Number.isFinite(value) && input.attrs[name] !== '' && input.attrs[name] !== undefined ? value : otherwise
      }
      const slider: Block = { type: 'slider', id: input.id, label, min: number('min', 0), max: number('max', 100), step: number('step', 1), value: number('value', 50) }
      const track = stops(input.attrs['data-track'])
      return [track ? { ...slider, track } : slider]
    }
    return []
  }
  if (['span', 'svg', 'input', 'small', 'b', 'i', 'img', 'iframe'].includes(part.tag)) return []
  return joined(part.children.flatMap(toBlocks))
}

/** Figures side by side are one row of them, and so are buttons. */
function joined(blocks: Block[]): Block[] {
  const out: Block[] = []
  for (const block of blocks) {
    const before = out.at(-1)
    if (block.type === 'figures' && before?.type === 'figures') out[out.length - 1] = { type: 'figures', items: [...before.items, ...block.items] }
    else if (block.type === 'buttons' && before?.type === 'buttons') out[out.length - 1] = { type: 'buttons', items: [...before.items, ...block.items] }
    else if (block.type === 'rows' && before?.type === 'rows' && !block.tiles && !before.tiles) out[out.length - 1] = { type: 'rows', items: [...before.items, ...block.items] }
    else out.push(block)
  }
  return out
}

/** A whole card from the part of the page that holds it. */
export function toCard(name: string, part: Part, big = false): Card {
  const blocks = toBlocks(part)
  const close = blocks.find((block) => block.type === 'title' && block.close)
  const search = blocks.find((block) => block.type === 'search')
  return {
    name,
    blocks,
    big,
    ...(close?.type === 'title' && close.close && { close: close.close }),
    ...(part.attrs['data-sheet'] === 'full' && { full: true }),
    ...(search?.type === 'search' && { pull: search.go.id }),
  }
}
