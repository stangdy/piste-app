import type { Favourites } from './favourites.ts'
import { destinations, type Destination } from '../core/places.ts'
import { en, t } from './i18n.ts'
import type { Difficulty } from '../core/graph.ts'
import { liftsBeyond, outOfReach, placesBeyond } from '../core/reach.ts'
import type { Place, ResortPack } from '../core/resort.ts'
import { byId, makeButton } from './dom.ts'
import type { Pins } from './pins.ts'
import type { Platform } from './platform/types.ts'
import type { Starred } from './saved-card.ts'
import { light, savedHardest } from './difficulty.ts'
import { badgeOf, BADGES, HERE_BADGE } from './marks.ts'
import { COLOURS } from './views/layers.ts'
import type { RouteGuide } from './route.ts'
import { metres, runName, sign } from './words.ts'
import { findByName, remember } from '../core/search.ts'
import { distance, nearestOnPath } from '../core/geo.ts'
import type { Fix } from '../core/types.ts'
import type { SearchSheet, SheetRow, SheetSection } from './platform/types.ts'
import { load } from './saved.ts'

/** Enough to choose from without scrolling far. */
const MOST_FOUND = 20
/** Where they went lately. */
const RECENT = 5
const isKeys = (value: unknown): value is string[] => Array.isArray(value) && value.every((each) => typeof each === 'string')
const KIND_WORDS: Record<Exclude<Destination['kind'], 'run'>, string> = {
  lift: en('Lift'),
  restaurant: en('Restaurant'),
  toilets: en('Toilets'),
  parking: en('Car park'),
  settlement: en('Village'),
  col: en('Pass'),
  peak: en('Peak'),
  pin: en('Pin'),
  sign: en('Big letters'),
}
/** Someone else in their group, for the sheet. */
export interface Member {
  id: string
  name: string
  detail: string
}

const GROUPS: [title: string, kinds: Destination['kind'][]][] = [
  [en('Lifts'), ['lift']],
  [en('Runs'), ['run']],
  [en('Food and drink'), ['restaurant']],
  [en('Toilets'), ['toilets']],
  [en('Car parks'), ['parking']],
  [en('Villages and passes'), ['settlement', 'col', 'peak']],
  [en('Big letters for photos'), ['sign']],
]

/** Runs and lifts too hard for them, and places only got to by such runs, are kept back in the lists, below a line that shows them. */
const KEPT_BACK: Partial<Record<Destination['kind'], [show: string, hide: string]>> = {
  lift: [en('Show lifts to harder runs ({n})'), en('Hide lifts to harder runs')],
  run: [en('Show harder runs ({n})'), en('Hide harder runs')],
  restaurant: [en('Show food reached by harder runs ({n})'), en('Hide food reached by harder runs')],
  toilets: [en('Show toilets reached by harder runs ({n})'), en('Hide toilets reached by harder runs')],
  settlement: [en('Show places reached by harder runs ({n})'), en('Hide places reached by harder runs')],
  sign: [en('Show letters reached by harder runs ({n})'), en('Hide letters reached by harder runs')],
}

const NEAREST: [id: string, kind: Place['kind']][] = [['nearest-toilets', 'toilets'], ['nearest-restaurant', 'restaurant']]

/** "Where to?": everywhere the app can guide people to. */
/** `onHardest` hears the hardest run they'll ski and the lifts that lead only to harder ones, at the start and whenever it changes. */
export async function setUpPicker(platform: Platform, pack: ResortPack, route: RouteGuide, pins: Pins, favourites: Favourites, real: () => Fix | null, onHardest: (level: Difficulty, beyond: ReadonlySet<number>) => void = () => {}) {
  const sheet = platform.searchSheet
  const recent = await load<string[]>(platform, `recent-${pack.id}`, [], isKeys)
  let group: { members: () => Member[]; goTo: (id: string) => void } | null = null
  const picker = byId('picker') as HTMLDialogElement
  const problem = byId('picker-problem')
  const pasted = byId('pasted') as HTMLInputElement

  /** The end of the route being looked at that they are choosing afresh, if that is why the list is open. */
  let changing: 'from' | 'to' | null = null

  const anyway = byId('picker-anyway')
  let goAnyway = () => {}

  const explain = (text: string | null) => {
    byId('picker-trouble').hidden = text === null
    anyway.hidden = true
    problem.textContent = text
  }
  const choose = (to: Destination, limit: Difficulty | null = null) => {
    // A way that keeps to their colours, but for a run they can't avoid, such as the one they're on: asked first.
    // Another end for a route being looked at: its card says if it takes a harder run.
    const way = limit === null && !changing ? route.estimate(to) : null
    if (way?.warns) {
      void platform.ask({ title: t('Go with a harder run?'), message: way.why!, yes: t('Show the way'), no: t('Cancel') }).then((yes) => yes && show(to, limit))
      return
    }
    show(to, limit)
  }
  /** From Saved, which stays up while they are asked, and is put away by `leave`. Says why if there is no way. */
  const goSaved = async (to: Destination, leave: () => void): Promise<string | null> => {
    const way = route.estimate(to)
    if (way.route === false) return way.text
    if (
      (way.harder || way.warns) &&
      !(await platform.ask({ title: t('Go with a harder run?'), message: way.why ?? way.text, yes: t('Show the way'), no: t('Cancel') }))
    )
      return null
    leave()
    show(to, way.harder)
    return null
  }
  const show = (to: Destination | 'here', limit: Difficulty | null) => {
    const trouble = changing ? route.change(changing, to, limit) : to === 'here' ? null : route.preview(to, limit)
    explain(trouble?.text ?? null)
    if (trouble) {
      const { harder } = trouble
      anyway.hidden = harder === null
      if (harder) {
        anyway.textContent = t('Show with a {run}', { run: runName(harder) })
        goAnyway = () => show(to, harder)
      }
      sheet?.trouble(trouble.text, harder ? { id: 'anyway', title: anyway.textContent, colour: COLOURS[harder], symbol: 'arrow.triangle.turn.up.right.diamond.fill' } : null)
      return byId('picker-trouble').scrollIntoView({ block: 'center' })
    }
    if (to !== 'here' && to.kind !== 'pin') void recent.set(remember(recent.get(), keyOf(to), RECENT))
    // Changing only where it starts, a pin it leads to stays.
    if (changing !== 'from') pins.clear()
    picker.close()
    sheet?.close()
  }

  const drawPins = () => {
    byId('picker-home').setAttribute('aria-label', t(pins.home() ? 'Take me home' : 'Set your home'))
    byId('saved-pins').hidden = pins.saved().length === 0
    byId('saved-list').replaceChildren(
      ...pins.saved().map((pin) => {
        const row = document.createElement('div')
        row.className = 'saved'
        const go = makeButton('choice', pin.name)
        go.addEventListener('click', () => {
          if (changing) return show(pins.destinationOf(pin), null)
          picker.close()
          pins.show(pin)
        })
        const remove = makeButton('choice', t('Remove'))
        remove.setAttribute('aria-label', t('Remove {name}', { name: pin.name }))
        remove.addEventListener('click', () => {
          // Asks once more, as there is no way to undo it.
          if (remove.dataset['sure'] === undefined) {
            remove.dataset['sure'] = ''
            remove.textContent = t('Sure?')
            remove.setAttribute('aria-label', t('Yes, remove {name}', { name: pin.name }))
          } else pins.remove(pin.name)
        })
        row.append(go, remove)
        return row
      }),
    )
  }
  pins.onChange(drawPins)

  const all = destinations(pack)
  const choice = (to: Destination) => {
    const button = makeButton('choice', ...(to.kind === 'lift' || to.kind === 'run' ? [sign({ ...to, kind: to.kind })] : []), to.name)
    button.addEventListener('click', () => choose(to))
    return button
  }
  const search = byId('search') as HTMLInputElement
  // Once searching, it stays tall until it closes: shrinking when a result takes the focus would move the result from under the finger.
  // The shortcuts stay until they type, as the keyboard comes up as soon as it opens.
  search.addEventListener('focus', () => search.closest('dialog')!.classList.add('typing'))
  search.closest('dialog')!.addEventListener('close', (event) => (event.currentTarget as HTMLElement).classList.remove('searching', 'typing'))
  const find = () => {
    const wanted = search.value.trim()
    picker.classList.toggle('searching', wanted !== '')
    const found = findByName(all, wanted, MOST_FOUND)
    byId('found').replaceChildren(...found.map(choice), ...(wanted && found.length === 0 ? [t('Nothing here has that name.')] : []))
  }
  search.addEventListener('input', find)
  let level: Difficulty = 'advanced'
  let beyond: ReadonlySet<number> = new Set()
  let farPlaces: ReadonlySet<Destination> = new Set()
  /** Each group of places: those for them, and any too hard, kept back. */
  const groups = () =>
    GROUPS.flatMap(([title, kinds]) => {
      const group = all.filter((to) => kinds.includes(to.kind))
      if (group.length === 0) return []
      const hard = group.filter((to) => outOfReach(pack, to, level, beyond) || farPlaces.has(to))
      const [show, hide] = KEPT_BACK[kinds[0]!] ?? []
      const more = hard.length > 0 && show && hide ? { show: t(show, { n: hard.length }), hide: t(hide), places: hard } : undefined
      return [{ title: t(title), kinds, places: more ? group.filter((to) => !hard.includes(to)) : group, more }]
    })
  /** Drawn when the level changes, not each time the list opens: groups they have unfolded stay so. */
  const drawList = () => {
    const unfolded = new Set([...picker.querySelectorAll<HTMLElement>('#picker-list details[open]')].map((section) => section.dataset['kind']))
    byId('picker-list').replaceChildren(
      ...groups().map(({ title, kinds, places, more }) => {
        const section = document.createElement('details')
        section.dataset['kind'] = kinds[0]
        section.open = unfolded.has(kinds[0]!)
        const summary = document.createElement('summary')
        summary.textContent = title
        section.append(summary, ...places.map(choice))
        if (more) {
          const rest = document.createElement('div')
          rest.hidden = true
          rest.append(...more.places.map(choice))
          const button = makeButton('choice', more.show)
          button.classList.add('more')
          button.setAttribute('aria-expanded', 'false')
          button.addEventListener('click', () => {
            rest.hidden = !rest.hidden
            button.textContent = rest.hidden ? more.show : more.hide
            button.setAttribute('aria-expanded', String(!rest.hidden))
          })
          section.append(button, rest)
        }
        return section
      }),
    )
  }

  anyway.addEventListener('click', () => goAnyway())
  byId('search-cancel').addEventListener('click', () => picker.close())
  // A different limit may make it possible after all.
  for (const limit of picker.querySelectorAll('input[name="hardest"]')) limit.addEventListener('change', () => explain(null))
  const keyOf = (to: Destination) => `${to.kind}:${to.name}`
  /** How far, in a straight line: to the foot of a lift, or the nearest part of anything else. */
  const away = (to: Destination) => {
    const fix = real()
    if (!fix || to.goals.length === 0) return ''
    const metresAway = Math.min(
      ...to.goals.map(({ edge }) => {
        const path = pack.graph.edges[edge]!.path
        return to.kind === 'lift' ? distance(fix, path[0]!) : (nearestOnPath(fix, path)?.distance ?? Infinity)
      }),
    )
    return Number.isFinite(metresAway) ? metres(metresAway) : ''
  }
  const rowOf = (to: Destination): SheetRow => {
    const words = to.kind === 'run' ? t('Run') : t(KIND_WORDS[to.kind])
    const kind = words.charAt(0).toUpperCase() + words.slice(1)
    const far = away(to)
    const detail = far ? `${kind} · ${far}` : kind
    const id = `to:${all.indexOf(to)}`
    const [colour, symbol] = badgeOf(to)
    return { id, title: to.name, detail, colour, symbol }
  }
  const starred = () => favourites.keys().flatMap((key) => all.filter((to) => keyOf(to) === key).slice(0, 1))
  const recents = () => recent.get().flatMap((key) => all.filter((to) => keyOf(to) === key).slice(0, 1))

  const words = () => (changing === 'from' ? t('Choose a start') : changing ? t('Choose a destination') : t('Run, lift, restaurant…'))
  /** Everything the phone's own sheet shows, with one group of places first if that is what they asked for. */
  const content = (kind?: Destination['kind']): SearchSheet => {
    const nearby: SheetRow[] = [
      { id: 'home', title: t('Home'), detail: t(pins.home() ? 'Take me home' : 'Set your home'), colour: '#0a84ff', symbol: 'house.fill' },
      ...NEAREST.filter(([, kind]) => all.some((to) => to.kind === kind)).map(([id, kind]): SheetRow => ({ id, title: t(kind === 'toilets' ? 'Toilets' : 'Food'), colour: BADGES[kind][0], symbol: BADGES[kind][1] })),
      { id: 'drop', title: t('Drop a pin'), colour: BADGES.pin[0], symbol: 'mappin.and.ellipse' },
    ]
    const browse = groups().map(({ title, kinds, places, more }) => ({
      title,
      rows: places.map(rowOf),
      ...(more && { more: { show: more.show, hide: more.hide, rows: more.places.map(rowOf) } }),
      first: kind !== undefined && kinds.includes(kind),
    }))
    const members = changing ? [] : (group?.members() ?? [])
    return {
      placeholder: words(),
      cancel: t('Cancel'),
      remove: t('Remove'),
      nothing: t('Nothing here has that name.'),
      caution: t('This app can’t tell which lifts, runs, restaurants and toilets are open. Check the resort’s boards.'),
      nearbyTitle: t('Find nearby'),
      nearby: changing === 'from' ? [] : changing ? nearby.filter(({ id }) => id.startsWith('nearest-')) : nearby,
      sections: [
        ...(changing === 'from' && route.located() ? [{ title: '', rows: [{ id: 'here', title: t('My location'), colour: HERE_BADGE[0], symbol: HERE_BADGE[1] }] }] : []),
        ...browse.filter(({ first }) => first),
        ...(starred().length > 0 ? [{ title: t('Favourites'), rows: starred().map(rowOf) }] : []),
        ...(recents().length > 0 ? [{ title: t('Recents'), rows: recents().map((to): SheetRow => ({ ...rowOf(to), id: `recent:${all.indexOf(to)}`, removable: true })) }] : []),
        ...(pins.saved().length > 0
          ? [{ title: t('Your pins'), rows: pins.saved().map((pin): SheetRow => ({ id: `pin:${pin.name}`, title: pin.name, colour: BADGES.pin[0], symbol: 'mappin', removable: true })) }]
          : []),
        ...(members.length > 0 ? [{ title: t('Your group'), rows: members.map((member): SheetRow => ({ id: `friend:${member.id}`, title: member.name, detail: member.detail, colour: '#7d3cdc', letter: [...member.name][0]!.toUpperCase() })) }] : []),
        ...browse.filter(({ first }) => !first),
        ...(changing ? [] : [{ title: t('More'), rows: [{ id: 'paste', title: t('Open a pin link'), detail: t('Pastes the link you copied'), colour: '#8e8e93', symbol: 'link' }] }]),
      ].map(({ title, rows, more }: SheetSection) => ({ title, rows, ...(more && { more }) })),
      searchable: all.map(rowOf),
      most: MOST_FOUND,
      // Asked for the runs, or the lifts, they want the list rather than the keyboard.
      typing: kind === undefined,
    }
  }
  /** What a row in the phone's own sheet does. */
  const act = (id: string) => {
    const [what, ...rest] = id.split(':')
    const value = rest.join(':')
    if (what === 'anyway') return goAnyway()
    if (what === 'nearest-toilets' || what === 'nearest-restaurant') return goNearest(what === 'nearest-toilets' ? 'toilets' : 'restaurant')
    if (what === 'here') return show('here', null)
    if (what === 'pin' && changing) {
      const pin = pins.saved().find(({ name }) => name === value)
      return pin && show(pins.destinationOf(pin), null)
    }
    if (what === 'to' || what === 'recent') return choose(all[Number(value)]!)
    // Asks first if it takes a harder run, over the list, which closes once they agree.
    if (what === 'home' && pins.home()) return void pins.goHome(() => sheet?.close())
    sheet?.close()
    if (what === 'home') return pins.aim(true)
    if (what === 'drop') return pins.aim()
    if (what === 'pin') {
      const pin = pins.saved().find(({ name }) => name === value)
      if (pin) pins.show(pin)
    }
    if (what === 'friend') group?.goTo(value)
  }

  // The phone's panel, pulled up, turns into the list on the way, so it needs to know what the list shows:
  // told once the rest is set up, which the list draws on.
  if (sheet) setTimeout(() => sheet.prepare(content()), 500)

  /** Opens the list, at one group of places if that is what they asked for. */
  const open = (kind?: Destination['kind'], end: typeof changing = null) => {
    changing = end
    explain(null)
    if (sheet) {
      return sheet.open(content(kind), {
        pick: act,
        remove(id) {
          if (id.startsWith('pin:')) return pins.remove(id.slice('pin:'.length))
          const gone = keyOf(all[Number(id.slice('recent:'.length))]!)
          void recent.set(recent.get().filter((key) => key !== gone))
        },
        paste(text) {
          const trouble = pins.open(text)
          if (trouble) sheet.trouble(trouble, null)
          else sheet.close()
        },
        closed: () => explain(null),
      })
    }
    drawPins()
    drawRecents()
    // Harder ones they asked to see last time are put away again.
    for (const more of picker.querySelectorAll<HTMLElement>('.more[aria-expanded="true"]')) more.click()
    picker.classList.toggle('choosing', changing !== null)
    picker.classList.toggle('starting', changing === 'from')
    byId('picker-here').hidden = changing !== 'from' || !route.located()
    search.placeholder = words()
    search.value = ''
    find()
    picker.showModal()
    picker.scrollTop = 0
    if (!kind) return
    const group = picker.querySelector<HTMLDetailsElement>(`details[data-kind="${kind}"]`)
    if (!group) return
    group.open = true
    group.scrollIntoView({ block: 'center' })
  }

  /** In the web page's own panel: where they went lately, and their group. */
  const webRow = (row: SheetRow, sign: HTMLElement, onClick: () => void) => {
    const button = makeButton('row')
    const words = document.createElement('span')
    const title = document.createElement('b')
    title.textContent = row.title
    words.append(title)
    if (row.detail) {
      const detail = document.createElement('small')
      detail.textContent = row.detail
      words.append(detail)
    }
    button.append(sign, words)
    button.addEventListener('click', onClick)
    return button
  }
  const badge = (row: SheetRow) => {
    const element = document.createElement('i')
    element.className = 'badge'
    element.style.setProperty('--badge', row.colour)
    element.textContent = row.letter ?? ''
    return element
  }
  const drawRecents = () => {
    const stars = starred()
    byId('favourites').hidden = stars.length === 0
    byId('favourite-list').replaceChildren(...stars.map((to) => webRow(rowOf(to), to.kind === 'lift' || to.kind === 'run' ? sign({ ...to, kind: to.kind }) : badge(rowOf(to)), () => choose(to))))
    const found = recents()
    byId('recents').hidden = found.length === 0
    byId('recent-list').replaceChildren(...found.map((to) => webRow(rowOf(to), to.kind === 'lift' || to.kind === 'run' ? sign({ ...to, kind: to.kind }) : badge(rowOf(to)), () => choose(to))))
    const members = group?.members() ?? []
    byId('picker-group').hidden = members.length === 0
    byId('group-list').replaceChildren(
      ...members.map((member) => {
        const row: SheetRow = { id: member.id, title: member.name, detail: member.detail, colour: '#7d3cdc', letter: [...member.name][0]!.toUpperCase() }
        return webRow(row, badge(row), () => {
          picker.close()
          group?.goTo(member.id)
        })
      }),
    )
  }
  byId('go').addEventListener('click', () => {
    open()
    // Straight away, while the tap still counts, or phones won't bring up the keyboard.
    if (!sheet) search.focus({ preventScroll: true })
  })
  for (const end of ['from', 'to'] as const) byId(`preview-${end}`).addEventListener('click', () => open(undefined, end))
  byId('picker-here').addEventListener('click', () => show('here', null))
  byId('runs').addEventListener('click', () => open('run'))
  byId('lifts').addEventListener('click', () => open('lift'))

  // The hardest run they'll ski: chosen from the menu, whose line shows it in its colour, and kept for next time.
  const limits = [...picker.querySelectorAll<HTMLInputElement>('input[name="hardest"]')]
  const kept = await savedHardest(platform)
  const row = byId('open-difficulty')
  const card = byId('difficulty-card') as HTMLDialogElement
  const choices = [...card.querySelectorAll<HTMLElement>('[data-hardest]')]
  const showLimit = () => {
    level = limits.find((input) => input.checked)!.value as Difficulty
    beyond = liftsBeyond(pack.graph, level)
    farPlaces = placesBeyond(pack, all, level)
    row.dataset['colour'] = COLOURS[level]
    row.textContent = `${t('Difficulty')} · ${choices.find((choice) => choice.dataset['hardest'] === level)!.textContent}`
    light(choices, level)
    drawList()
    onHardest(level, beyond)
  }
  for (const input of limits) {
    input.checked = input.value === kept.get()
    input.addEventListener('change', () => {
      void kept.set(input.value as Difficulty)
      showLimit()
      sheet?.prepare(content())
    })
  }
  row.addEventListener('click', () => {
    ;(byId('about') as HTMLDialogElement).close()
    card.showModal()
  })
  for (const choice of choices) {
    choice.addEventListener('click', () => {
      const input = limits.find(({ value }) => value === choice.dataset['hardest'])!
      input.checked = true
      input.dispatchEvent(new Event('change'))
      card.close()
    })
  }
  showLimit()
  byId('picker-home').addEventListener('click', () => {
    if (pins.home()) return void pins.goHome(() => picker.close())
    picker.close()
    pins.aim(true)
  })
  function goNearest(kind: Place['kind']) {
    const found = route.nearest(kind)
    if (typeof found !== 'string') return choose(found)
    explain(found)
    sheet?.trouble(found, null)
    byId('picker-trouble').scrollIntoView({ block: 'center' })
  }
  for (const [id, kind] of NEAREST) {
    byId(id).hidden = !all.some((to) => to.kind === kind)
    byId(id).addEventListener('click', () => goNearest(kind))
  }
  byId('picker-drop').addEventListener('click', () => {
    picker.close()
    pins.aim()
  })
  byId('paste-form').addEventListener('submit', (event) => {
    event.preventDefault()
    const trouble = pins.open(pasted.value)
    explain(trouble)
    if (trouble) return
    pasted.value = ''
    picker.close()
  })
  return {
    /** Their favourites, as rows, newest first, and the way to each. */
    favourites: (): Starred[] => starred().map((to) => ({ to, row: rowOf(to), go: (leave) => goSaved(to, leave) })),
    /** The group, once it is set up, to list its members. */
    useGroup(members: () => Member[], goTo: (id: string) => void) {
      group = { members, goTo }
    },
  }
}
