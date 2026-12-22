/**
 * The standard way a card is shown in the phone's own panel. Each card is written once, as part of
 * the page; this turns what it shows into a short list of building blocks, which the panel draws
 * the same way for every card. What the blocks name by `id` is pressed or changed on the page.
 */

/** As much of a piece of the page as a card needs. Only pieces that can be seen are included. */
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
  /** For a button that opens a pop-out menu, what is in it. */
  menu?: Part
  children: Part[]
}

/** Some words, or a colour mark: a run's dot, or a lift's square. */
export type Piece = { text: string } | { mark: string; square?: boolean }

export interface Action {
  id: string
  label: string
  /** An SF Symbol, where the page names one. */
  symbol?: string
  colour?: string
  /** Shows only its symbol, as on the page, where it has no words of its own; `label` is for screen readers. */
  icon?: boolean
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

export type ButtonStyle = 'primary' | 'secondary' | 'tinted'

export type Block =
  | { type: 'title'; text: string; detail?: string; close?: string }
  | { type: 'text'; text: string; tone: 'body' | 'secondary' | 'warning'; pieces?: Piece[] }
  | { type: 'search'; go: Action; menu?: Action }
  | { type: 'shortcuts'; items: Shortcut[] }
  | { type: 'buttons'; items: (Action & { style: ButtonStyle; menu?: MenuItem[] })[] }
  | { type: 'figures'; items: { value: string; label: string }[] }
  | { type: 'list'; items: string[]; pieces?: (Piece[] | null)[] }
  | { type: 'toggle'; id: string; label: string; on: boolean }
  | { type: 'slider'; id: string; label: string; min: number; max: number; step: number; value: number }
  | ({ type: 'chart'; id: string } & Chart)

/**
 * A chart of height along the way, as a piece of the page carries it in `data-chart`. Sliding along it
 * picks a point, by its place in `points`.
 */
export interface Chart {
  /** Metres along, and height in metres. */
  points: [number, number][]
  /** The heights at the bottom and top of the chart, the same scale for every run. Metres. */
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
  has(part, 'tinted') ? 'tinted' : ['plain', 'soft', 'x', 'chip'].some((name) => has(part, name)) ? 'secondary' : 'primary'

function button(part: Part): Action & { style: ButtonStyle; menu?: MenuItem[] } {
  const menu = menuOf(part.menu)
  return { ...action(part), style: styleOf(part), ...(!part.text && symbolOf(part) && { icon: true }), ...(menu && { menu }) }
}

/** What a piece of the page shows, as blocks, in order. */
export function toBlocks(part: Part): Block[] {
  const kind = part.attrs['data-card']
  if (kind === 'skip') return []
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
    const title = find(part, (child) => has(child, 'card-title'))
    const detail = find(part, (child) => child.tag === 'p' && !has(child, 'card-title') && child.text !== '')
    const close = find(part, (child) => child.tag === 'button' && has(child, 'x'))
    return title || detail
      ? [{ type: 'title', text: title?.text ?? '', ...(detail && { detail: detail.text }), ...(close && { close: close.id }) }]
      : []
  }
  if (has(part, 'card-title')) return part.text ? [{ type: 'title', text: part.text }] : []
  if (has(part, 'actions')) {
    const items = part.children.filter((child) => child.tag === 'button').map(button)
    return items.length > 0 ? [{ type: 'buttons', items }] : []
  }
  if (part.tag === 'button') return [{ type: 'buttons', items: [button(part)] }]
  if (has(part, 'figure')) {
    const value = find(part, (child) => child.tag === 'b')?.text ?? ''
    const label = find(part, (child) => child.tag === 'small')?.text ?? ''
    return value ? [{ type: 'figures', items: [{ value, label }] }] : []
  }
  if (part.tag === 'p') {
    if (!part.text) return []
    const tone = part.attrs['data-tone'] === 'warning' ? 'warning' : has(part, 'status') ? 'secondary' : 'body'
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
    const items = lines.map((child) => child.text)
    const pieces = lines.some((child) => child.pieces) ? lines.map((child) => child.pieces ?? null) : undefined
    return items.length > 0 ? [{ type: 'list', items, ...(pieces && { pieces }) }] : []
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
      return [{ type: 'slider', id: input.id, label, min: number('min', 0), max: number('max', 100), step: number('step', 1), value: number('value', 50) }]
    }
    return []
  }
  if (['span', 'svg', 'input', 'small', 'b'].includes(part.tag)) return []
  return joined(part.children.flatMap(toBlocks))
}

/** Figures side by side are one row of them, and so are buttons. */
function joined(blocks: Block[]): Block[] {
  const out: Block[] = []
  for (const block of blocks) {
    const before = out.at(-1)
    if (block.type === 'figures' && before?.type === 'figures') out[out.length - 1] = { type: 'figures', items: [...before.items, ...block.items] }
    else if (block.type === 'buttons' && before?.type === 'buttons') out[out.length - 1] = { type: 'buttons', items: [...before.items, ...block.items] }
    else out.push(block)
  }
  return out
}

/** A whole card from the part of the page that holds it. */
export function toCard(name: string, part: Part, big = false): Card {
  const blocks = toBlocks(part)
  const close = blocks.find((block) => block.type === 'title' && block.close)
  return { name, blocks, big, ...(close?.type === 'title' && close.close && { close: close.close }) }
}
