import { expect, it } from 'vitest'
import { toBlocks, toCard, type Part } from '../../core/card'

/** A piece of the page, briefly. */
const part = (tag: string, more: Partial<Part> = {}, ...children: Part[]): Part => ({ tag, id: '', classes: [], text: '', attrs: {}, children, ...more })
const text = (tag: string, words: string, more: Partial<Part> = {}) => part(tag, { text: words, ...more })

it('turns a heading with a ✕ into a title that closes the card', () => {
  const heading = part('div', { classes: ['heading'] }, part('div', {}, text('p', 'La Chapelle', { classes: ['card-title'] }), text('p', 'Red run')), part('button', { id: 'line-close', classes: ['x'], attrs: { 'aria-label': 'Close details' } }))
  const card = toCard('line', part('section', {}, heading))
  expect(card.blocks).toEqual([{ type: 'title', text: 'La Chapelle', detail: 'Red run', close: 'line-close' }])
  expect(card.close).toBe('line-close')
})

it('turns buttons into one row, the first plain one secondary', () => {
  const actions = part('div', { classes: ['actions'] }, text('button', 'Directions', { id: 'go' }), text('button', 'Save', { id: 'save', classes: ['plain'] }))
  expect(toBlocks(actions)).toEqual([{ type: 'buttons', items: [{ id: 'go', label: 'Directions', style: 'primary' }, { id: 'save', label: 'Save', style: 'secondary' }] }])
  // Buttons side by side, without a row of their own, join up too.
  // One with only a picture on the page shows only its symbol.
  const menu = part('button', { id: 'm', classes: ['soft'], attrs: { 'aria-label': 'Menu and SOS', 'data-symbol': 'line.3.horizontal' } })
  expect(toBlocks(part('section', {}, menu, text('button', 'End', { id: 'e' })))).toEqual([
    { type: 'buttons', items: [{ id: 'm', label: 'Menu and SOS', symbol: 'line.3.horizontal', style: 'secondary', icon: true }, { id: 'e', label: 'End', style: 'primary' }] },
  ])
})

it('turns the search bar and shortcuts into their own blocks, with pop-out menus', () => {
  const find = part('div', { attrs: { 'data-card': 'search' } }, text('button', 'Where to?', { id: 'go' }), part('button', { id: 'open-about', classes: ['soft'], attrs: { 'aria-label': 'Menu and SOS', 'data-symbol': 'line.3.horizontal' } }))
  expect(toBlocks(find)).toEqual([{ type: 'search', go: { id: 'go', label: 'Where to?' }, menu: { id: 'open-about', label: 'Menu and SOS', symbol: 'line.3.horizontal' } }])

  const menu = part('div', {}, text('button', 'Everything', { id: 'b', attrs: { 'aria-label': 'Black' }, colour: '#111111', classes: ['off'] }), text('button', 'Most runs', { id: 'r', attrs: { 'aria-label': 'Red', 'aria-pressed': 'true' }, colour: '#d92b2b' }))
  const shortcuts = part(
    'div',
    { attrs: { 'data-card': 'shortcuts' } },
    text('button', 'Home', { id: 'home', attrs: { 'data-symbol': 'house.fill' }, colour: '#007aff' }),
    part('span', { classes: ['divider'] }),
    text('button', 'Difficulty', { id: 'difficulty', attrs: { 'aria-label': 'Difficulty: red' }, menu }),
  )
  expect(toBlocks(shortcuts)).toEqual([
    {
      type: 'shortcuts',
      items: [
        { id: 'home', label: 'Home', symbol: 'house.fill', colour: '#007aff' },
        { id: 'difficulty', label: 'Difficulty', menu: [{ id: 'b', label: 'Everything', colour: '#111111', dim: true }, { id: 'r', label: 'Most runs', colour: '#d92b2b', on: true }] },
      ],
    },
  ])
})

it('turns figures, lists, words, switches and sliders into blocks', () => {
  const figure = (value: string, label: string) => part('p', { classes: ['figure'] }, text('b', value), text('small', label))
  const dl = part('dl', {}, text('dt', 'Length'), text('dd', '1.2 km'), text('dt', 'Drop'), text('dd', '300 m'))
  const card = part(
    'section',
    {},
    figure('10:42', 'arrive'),
    figure('12', 'min'),
    text('p', 'Nearest lift: Arpettaz', { classes: ['status'] }),
    text('p', 'Has a black part', { attrs: { 'data-tone': 'warning' } }),
    text('p', ''),
    dl,
    part('ul', {}, text('li', 'Sunny in the morning'), text('li', '')),
    part('label', { classes: ['toggle'], text: 'Glove mode' }, part('input', { id: 'glove', attrs: { type: 'checkbox' }, checked: true })),
    part('label', { text: 'Time of day' }, part('input', { id: 'sun', attrs: { type: 'range', min: '480', max: '1080', step: '15', value: '600' } })),
  )
  expect(toBlocks(card)).toEqual([
    { type: 'figures', items: [{ value: '10:42', label: 'arrive' }, { value: '12', label: 'min' }] },
    { type: 'text', text: 'Nearest lift: Arpettaz', tone: 'secondary' },
    { type: 'text', text: 'Has a black part', tone: 'warning' },
    { type: 'figures', items: [{ label: 'Length', value: '1.2 km' }, { label: 'Drop', value: '300 m' }] },
    { type: 'list', items: ['Sunny in the morning'] },
    { type: 'toggle', id: 'glove', label: 'Glove mode', on: true },
    { type: 'slider', id: 'sun', label: 'Time of day', min: 480, max: 1080, step: 15, value: 600 },
  ])
})

it('leaves out what is marked to skip, and has no ✕ to close a card without one', () => {
  const card = toCard('browse', part('section', {}, part('div', { attrs: { 'data-card': 'skip' } }, text('p', 'Hidden')), text('p', 'Shown')), true)
  expect(card).toEqual({ name: 'browse', blocks: [{ type: 'text', text: 'Shown', tone: 'body' }], big: true })
})

it('finds figures boxed in a list, and reads a chart from its data', () => {
  const box = (name: string, value: string) => part('div', {}, text('dt', name), text('dd', value))
  expect(toBlocks(part('dl', {}, box('Length', '1.2 km'), box('Ride', '6 min')))).toEqual([
    { type: 'figures', items: [{ label: 'Length', value: '1.2 km' }, { label: 'Ride', value: '6 min' }] },
  ])
  const chart = { points: [[0, 1800], [500, 1700]], floor: 1700, ceiling: 1900, colour: '#e0202b', start: '1,800 m', end: '1,700 m', read: 'Slide along the chart' }
  expect(toBlocks(part('div', { id: 'line-chart', attrs: { 'data-chart': JSON.stringify(chart) } }))).toEqual([{ type: 'chart', id: 'line-chart', ...chart }])
  // A chart that can't be read is left out.
  expect(toBlocks(part('div', { attrs: { 'data-chart': '{' } }))).toEqual([])
})

it('keeps the colour marks among a route’s words', () => {
  const pieces = [{ mark: '#e0202b' }, { text: 'La Savonnette › ' }, { mark: '#5b1a8b', square: true }, { text: 'Grand Plan' }]
  const way = { ...text('p', 'La Savonnette › Grand Plan'), pieces }
  expect(toBlocks(part('section', {}, way))).toEqual([{ type: 'text', text: 'La Savonnette › Grand Plan', tone: 'body', pieces }])
  const facts = part('ul', {}, { ...text('li', 'From the top: Plan Bois'), pieces: [{ mark: '#1667e0' }, { text: 'Plan Bois' }] }, text('li', 'Sunny'))
  expect(toBlocks(facts)).toEqual([
    { type: 'list', items: ['From the top: Plan Bois', 'Sunny'], pieces: [[{ mark: '#1667e0' }, { text: 'Plan Bois' }], null] },
  ])
})
