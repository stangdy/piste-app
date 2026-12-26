import { expect, it } from 'vitest'
import { toBlocks, toCard, type Part } from '../../core/card'

/** A piece of the page, briefly. */
const part = (tag: string, more: Partial<Part> = {}, ...children: Part[]): Part => ({ tag, id: '', classes: [], text: '', attrs: {}, children, ...more })
const text = (tag: string, words: string, more: Partial<Part> = {}) => part(tag, { text: words, ...more })

it('puts the run’s colour mark before the title, not its colour in words', () => {
  const kind = text('p', 'Run', { pieces: [{ mark: '#e0202b' }, { text: 'Run' }] })
  const heading = part('div', { classes: ['heading'] }, part('div', {}, text('p', 'La Chapelle', { classes: ['card-title'] }), kind))
  expect(toCard('line', part('section', {}, heading)).blocks).toEqual([{ type: 'title', text: 'La Chapelle', detail: 'Run', mark: { mark: '#e0202b' } }])
  const here = text('p', 'Grand Plan lift', { classes: ['card-title'], pieces: [{ mark: '#6e3fa3', square: true }, { text: 'Grand Plan lift' }] })
  expect(toBlocks(here)).toEqual([{ type: 'title', text: 'Grand Plan lift', mark: { mark: '#6e3fa3', square: true } }])
})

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

it('shows a round button’s few words in its circle, its label for screen readers', () => {
  const pace = text('button', '4×', { id: 'p', classes: ['soft', 'round'], attrs: { 'aria-label': 'Speed: 4×' } })
  expect(toBlocks(part('section', {}, pace))).toEqual([{ type: 'buttons', items: [{ id: 'p', label: 'Speed: 4×', style: 'secondary', face: '4×' }] }])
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

it('colours a slider’s track as the page asks, where it can read it', () => {
  const slider = (track: string) =>
    toBlocks(part('section', {}, part('label', { text: 'Time' }, part('input', { id: 'sun', attrs: { type: 'range', min: '0', max: '10', step: '1', value: '5', 'data-track': track } }))))[0]
  expect(slider('#ffc93c 0, #8f9bb3 0.5')).toMatchObject({ track: [{ colour: '#ffc93c', at: 0 }, { colour: '#8f9bb3', at: 0.5 }] })
  expect(slider('yellow 0')).not.toHaveProperty('track')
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

it('turns a menu sheet into a title that closes it, rows, and a red button for help', () => {
  const heading = part('form', { classes: ['heading'] }, part('button', { id: 'shut', classes: ['grab'], attrs: { 'aria-label': 'Close' } }), text('h1', 'Ma Piste'))
  const sos = text('button', 'SOS: get help', { id: 'sos', attrs: { 'data-tone': 'danger' } })
  const friends = text('button', 'Friends', { id: 'friends', classes: ['plain'], attrs: { 'data-card': 'row', 'data-symbol': 'person.2.fill' } })
  const language = text('button', 'Language · English', { id: 'lang', classes: ['plain'], attrs: { 'data-card': 'row' } })
  const card = toCard('about', part('dialog', {}, heading, sos, friends, language))
  expect(card.close).toBe('shut')
  expect(card.blocks).toEqual([
    { type: 'title', text: 'Ma Piste', close: 'shut' },
    { type: 'buttons', items: [{ id: 'sos', label: 'SOS: get help', style: 'danger' }] },
    { type: 'rows', items: [{ id: 'friends', label: 'Friends', symbol: 'person.2.fill' }, { id: 'lang', label: 'Language · English' }] },
  ])
})

it('reads a list of choices as rows: names, details, letters, pictures, and the one chosen', () => {
  const friend = part('li', { text: 'A Anna 2 min ago' }, part('button', { id: 'anna', text: 'A Anna 2 min ago' }, text('i', 'A'), part('span', { text: 'Anna 2 min ago' }, text('b', 'Anna'), text('small', '2 min ago'))))
  const resort = part('button', { id: 'foy', text: 'Sainte Foy You’re here', attrs: { 'aria-current': 'true' } }, part('img', { image: 'data:image/png;base64,AA' }), part('span', { text: 'Sainte Foy You’re here' }, text('b', 'Sainte Foy'), text('small', 'You’re here')))
  const call = part('a', { id: 'call', text: 'Call rescue 112', classes: ['call'] }, text('span', '112'))
  expect(toBlocks(part('ul', { attrs: { 'data-card': 'rows' } }, friend, resort, call))).toEqual([
    {
      type: 'rows',
      items: [
        { id: 'anna', label: 'Anna', detail: '2 min ago', letter: 'A' },
        { id: 'foy', label: 'Sainte Foy', detail: 'You’re here', image: 'data:image/png;base64,AA', on: true },
        { id: 'call', label: 'Call rescue', detail: '112', danger: true },
      ],
    },
  ])
  // Tiles, as the maps to choose from, are rows drawn as pictures.
  const tiles = part('div', { attrs: { 'data-card': 'tiles' } }, part('button', { id: 'sat', text: 'Satellite', attrs: { 'aria-pressed': 'true' } }, part('span', { image: 'data:image/jpeg;base64,BB' })))
  expect(toBlocks(tiles)).toEqual([{ type: 'rows', tiles: true, items: [{ id: 'sat', label: 'Satellite', image: 'data:image/jpeg;base64,BB', on: true }] }])
})

it('reads text boxes, choices side by side, and section headings', () => {
  const name = part('input', { id: 'name', attrs: { type: 'text', placeholder: 'Your name', value: 'Andy' } })
  const code = part('input', { id: 'code', attrs: { type: 'text', placeholder: 'Group code', autocapitalize: 'characters', value: '' } })
  const option = (id: string, words: string, checked = false) => part('label', { text: words }, part('input', { id, attrs: { type: 'radio' }, checked }))
  const detail = part('div', { attrs: { role: 'radiogroup' } }, text('p', '3D detail'), part('div', { classes: ['segments'] }, option('auto', 'Automatic', true), option('on', 'On'), option('off', 'Off')), text('p', 'On, as this phone is quick enough.'))
  expect(toBlocks(part('div', {}, text('h2', 'Tell them where you are'), name, code, detail))).toEqual([
    { type: 'section', text: 'Tell them where you are' },
    { type: 'field', id: 'name', label: 'Your name', value: 'Andy' },
    { type: 'field', id: 'code', label: 'Group code', value: '', code: true },
    {
      type: 'choice',
      label: '3D detail',
      options: [{ id: 'auto', label: 'Automatic', on: true }, { id: 'on', label: 'On', on: false }, { id: 'off', label: 'Off', on: false }],
      note: 'On, as this phone is quick enough.',
    },
  ])
})

it('puts a figure at the end of a line to the right, as a step’s length', () => {
  const step = part('li', { text: 'Ski La Savonnette170 m', pieces: [{ mark: '#e0202b' }, { text: 'Ski La Savonnette170 m' }] }, part('span', { classes: ['sign'] }), text('span', '170 m'))
  expect(toBlocks(part('ol', {}, step))).toEqual([
    { type: 'list', items: ['Ski La Savonnette'], pieces: [[{ mark: '#e0202b' }, { text: 'Ski La Savonnette' }]], details: ['170 m'] },
  ])
})

it('draws a button inside a line at its end, and colour levels named by their labels', () => {
  const ask = part('div', { text: 'LocationShows where you are.Allowed' }, text('b', 'Location'), text('small', 'Shows where you are.'), part('button', { id: 'allow', text: 'Allowed', classes: ['allow', 'done'] }))
  const level = part('button', { id: 'red', attrs: { 'aria-label': 'Red', 'aria-pressed': 'true' }, colour: '#e0202b' })
  expect(toBlocks(part('div', { attrs: { 'data-card': 'rows' } }, ask))).toEqual([
    { type: 'rows', items: [{ id: 'allow', label: 'Location', detail: 'Shows where you are.', button: 'Allowed', done: true }] },
  ])
  expect(toBlocks(part('div', { attrs: { 'data-card': 'rows' } }, level))).toEqual([
    { type: 'rows', items: [{ id: 'red', label: 'Red', colour: '#e0202b', on: true }] },
  ])
  expect(toCard('setup', part('dialog', { attrs: { 'data-sheet': 'full' } }), false).full).toBe(true)
})

it('keeps a text box and its button side by side', () => {
  const join = part('div', {}, part('input', { id: 'code', attrs: { type: 'text', placeholder: 'Group code', value: '' } }), text('button', 'Join', { id: 'join', classes: ['plain'] }))
  expect(toBlocks(join)).toEqual([{ type: 'field', id: 'code', label: 'Group code', value: '', go: { id: 'join', label: 'Join', style: 'secondary' } }])
})

it('opens the search when a card with a search bar is pulled up, and only then', () => {
  const find = part('div', { attrs: { 'data-card': 'search' } }, text('button', 'Where to?', { id: 'go' }))
  expect(toCard('browse', part('section', {}, find)).pull).toBe('go')
  expect(toCard('line', part('section', {}, text('p', 'La Chapelle'))).pull).toBeUndefined()
})

it('gives a row its green tag, apart from its name, and the menu button its reminder dot', () => {
  const save = part('button', { id: 'download', text: 'Save maps offline Recommended', attrs: { 'data-card': 'row' } }, text('mark', 'Recommended'))
  expect(toBlocks(save)).toEqual([{ type: 'rows', items: [{ id: 'download', label: 'Save maps offline', tag: 'Recommended' }] }])
  const find = part('div', { attrs: { 'data-card': 'search' } }, text('button', 'Where to?', { id: 'go' }), part('button', { id: 'open-about', attrs: { 'aria-label': 'Menu and SOS', 'data-badge': '#34c759' } }))
  expect(toBlocks(find)).toEqual([{ type: 'search', go: { id: 'go', label: 'Where to?' }, menu: { id: 'open-about', label: 'Menu and SOS', badge: '#34c759' } }])
})

it('gives a line what sliding it either way offers', () => {
  const line = part('div', { classes: ['swipe'], text: 'La ChapelleRunShareRemove' },
    part('button', { id: 'r', text: 'La ChapelleRun' }, text('b', 'La Chapelle'), text('small', 'Run')),
    text('button', 'Share', { id: 's', attrs: { 'data-swipe': 'share', 'aria-label': 'Share La Chapelle' } }),
    text('button', 'Remove', { id: 'd', attrs: { 'data-swipe': 'remove', 'aria-label': 'Remove La Chapelle' } }))
  expect(toBlocks(part('div', { attrs: { 'data-card': 'rows' } }, line))).toEqual([
    { type: 'rows', items: [{ id: 'r', label: 'La Chapelle', detail: 'Run', share: { id: 's', label: 'Share' }, remove: { id: 'd', label: 'Remove' } }] },
  ])
})

it('gives a box for a few lines of writing room for them', () => {
  expect(toBlocks(part('textarea', { id: 't', attrs: { placeholder: 'What happened?', value: 'It' } }))).toEqual([{ type: 'field', id: 't', label: 'What happened?', value: 'It', long: true }])
})

it('sets a step’s length to the right once, and leaves a run named in a sentence where it is', () => {
  const step = part('li', { text: 'Ski Plan Bois400 m', pieces: [{ mark: '#00f' }, { text: 'Ski Plan Bois400\u00a0m' }] }, text('span', '400 m'))
  expect(toBlocks(part('ol', {}, step))).toEqual([{ type: 'list', items: ['Ski Plan Bois'], pieces: [[{ mark: '#00f' }, { text: 'Ski Plan Bois' }]], details: ['400 m'] }])
  const fact = part('li', { text: 'Runs from the top: L’Aiguille.' }, text('span', 'L’Aiguille'))
  expect(toBlocks(part('ul', {}, fact))).toEqual([{ type: 'list', items: ['Runs from the top: L’Aiguille.'] }])
})

it('puts a way back beside the title, if the page has one', () => {
  const heading = part('form', { classes: ['heading'] }, part('button', { id: 'shut', classes: ['grab'] }), part('button', { id: 'reports-back', classes: ['back'] }), text('h1', 'Your reports'))
  expect(toCard('reports', part('dialog', {}, heading)).blocks).toEqual([{ type: 'title', text: 'Your reports', close: 'shut', back: 'reports-back' }])
})

it('keeps things to read together, each with its picture', () => {
  const stage = part('div', { attrs: { 'data-symbol': 'checkmark' }, colour: '#34c759' }, text('h2', 'Status: Resolved'), text('p', 'Sent 24 Dec'))
  expect(toBlocks(part('div', { attrs: { 'data-card': 'facts' } }, stage))).toEqual([{ type: 'facts', items: [{ label: 'Status: Resolved', text: 'Sent 24 Dec', symbol: 'checkmark', colour: '#34c759' }] }])
})

it('reads the two ends of a route, and the button that swaps them', () => {
  const end = (id: string, name: string, label: string) => part('button', { id, text: name, colour: '#0a84ff', attrs: { 'aria-label': label, 'data-symbol': 'location.fill' } }, part('i'), text('b', name))
  const swap = part('button', { id: 'swap', attrs: { 'aria-label': 'Swap', 'data-symbol': 'arrow.up.arrow.down' } })
  expect(toBlocks(part('div', { attrs: { 'data-card': 'ends' } }, end('a', 'My location', 'From My location'), end('b', 'Aiguille', 'To Aiguille'), swap))).toEqual([
    {
      type: 'ends',
      items: [{ id: 'a', label: 'My location', symbol: 'location.fill', colour: '#0a84ff' }, { id: 'b', label: 'Aiguille', symbol: 'location.fill', colour: '#0a84ff' }],
      labels: ['From My location', 'To Aiguille'],
      swap: { id: 'swap', label: 'Swap', symbol: 'arrow.up.arrow.down' },
    },
  ])
})
