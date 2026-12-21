import type { Difficulty } from '../core/graph.ts'
import { LEVELS, levelButtons, savedHardest } from './difficulty.ts'
import { byId } from './dom.ts'
import { resortTiles, savedMapsWanted } from './download.ts'
import type { Platform, Result } from './platform/types.ts'
import { catalog, loadResort } from './resorts.ts'
import { surroundings } from './views/map-view.ts'
import { COLOUR_NAMES } from './words.ts'

/** What they chose while setting up. */
export interface Answers {
  resort: string
  hardest: Difficulty
  saveMaps: boolean
}

/**
 * One screen of setting up. To ask something new, add a step here: it shows a title, a line
 * under it, and whatever it builds, and changes the answers as they choose.
 */
interface Step {
  title: string
  note: string
  build(answers: Answers, platform: Platform): HTMLElement | Promise<HTMLElement>
}

const choiceCard = (title: string, words: string, chosen: boolean, picture?: string | null) => {
  const card = document.createElement('button')
  card.type = 'button'
  card.className = 'setup-card'
  card.setAttribute('aria-pressed', String(chosen))
  if (picture) {
    const image = document.createElement('img')
    image.src = picture
    image.alt = ''
    card.append(image)
  }
  const text = document.createElement('span')
  const bold = document.createElement('b')
  bold.textContent = title
  text.append(bold)
  if (words) {
    const small = document.createElement('small')
    small.textContent = words
    text.append(small)
  }
  card.append(text)
  return card
}

/** Only one card in a group stays chosen. */
const pickOne = (cards: HTMLElement[], chosen: HTMLElement) => {
  for (const card of cards) card.setAttribute('aria-pressed', String(card === chosen))
}

const LEVEL_WORDS: Record<Difficulty, string> = {
  novice: 'Gentle runs only',
  easy: 'Easy, wide runs',
  intermediate: 'Most of the mountain',
  advanced: 'Everything, steep and narrow too',
}

const STEPS: Step[] = [
  {
    title: 'Choose your resort',
    note: 'More resorts are on the way.',
    build(answers) {
      const list = document.createElement('div')
      list.className = 'setup-list'
      const cards = catalog.map(({ id, name, picture }) => {
        const card = choiceCard(name, '', id === answers.resort, picture)
        card.addEventListener('click', () => {
          answers.resort = id
          pickOne(cards, card)
        })
        return card
      })
      list.append(...cards)
      return list
    },
  },
  {
    title: 'How hard do you ski?',
    note: 'Routes keep to runs up to this colour. You can change it any time.',
    build(answers) {
      const row = document.createElement('div')
      row.className = 'setup-levels'
      const words = document.createElement('div')
      words.className = 'setup-level-words'
      const say = (level: Difficulty) => {
        const name = COLOUR_NAMES[level]
        words.innerHTML = ''
        const bold = document.createElement('b')
        bold.textContent = `Up to ${name}`
        const small = document.createElement('small')
        small.textContent = LEVEL_WORDS[level]
        words.append(bold, small)
      }
      row.append(
        levelButtons(answers.hardest, (level) => {
          answers.hardest = level
          say(level)
        }),
        words,
      )
      say(answers.hardest)
      return row
    },
  },
  {
    title: 'Allow location and compass',
    note: 'So the map is ready the moment you’re on the slopes. Your position stays on your phone.',
    build(_answers, platform) {
      const list = document.createElement('div')
      list.className = 'setup-list'
      const row = (name: string, words: string, ask: () => Promise<Result>) => {
        const card = document.createElement('div')
        card.className = 'setup-card setup-ask'
        const text = document.createElement('span')
        const bold = document.createElement('b')
        bold.textContent = name
        const small = document.createElement('small')
        small.textContent = words
        text.append(bold, small)
        const allow = document.createElement('button')
        allow.type = 'button'
        allow.className = 'allow'
        allow.textContent = 'Allow'
        allow.setAttribute('aria-label', `Allow ${name.toLowerCase()}`)
        allow.addEventListener('click', async () => {
          allow.disabled = true
          allow.textContent = '…'
          const result = await ask()
          allow.classList.toggle('done', result.ok)
          allow.textContent = result.ok ? 'Allowed' : result.reason === 'unsupported' ? 'Not on this phone' : 'Not allowed'
          if (!result.ok && result.reason !== 'unsupported') small.textContent = 'You can turn it on later in your phone’s settings.'
        })
        card.append(text, allow)
        return card
      }
      list.append(
        row('Location', 'Shows where you are on the map.', () => platform.location.requestPermission()),
        row('Compass', 'Turns the map the way you’re facing.', () => platform.compass.requestPermission()),
      )
      return list
    },
  },
  {
    title: 'Save maps for offline use?',
    note: 'There’s often no signal on the mountain. Best done on Wi-Fi.',
    async build(answers) {
      const list = document.createElement('div')
      list.className = 'setup-list'
      const { pack, heights } = await loadResort(answers.resort)
      const megabytes = Math.round([...resortTiles(pack, surroundings(pack), heights).values()].reduce((sum, size) => sum + size, 0))
      const now = choiceCard('Save them now', `About ${megabytes} MB. They save while you use the app.`, answers.saveMaps)
      const later = choiceCard('Later', 'You can save them from the bottom panel.', !answers.saveMaps)
      now.addEventListener('click', () => {
        answers.saveMaps = true
        pickOne([now, later], now)
      })
      later.addEventListener('click', () => {
        answers.saveMaps = false
        pickOne([now, later], later)
      })
      list.append(now, later)
      return list
    },
  },
]

/** The first-time set-up, a few simple screens; Done opens the map. Calls back with their answers. */
export async function setUp(platform: Platform, resort: string | null): Promise<Answers> {
  const page = byId('setup') as HTMLDialogElement
  const body = byId('setup-body')
  const back = byId('setup-back') as HTMLButtonElement
  const next = byId('setup-next') as HTMLButtonElement
  const dots = byId('setup-dots')
  const hardest = await savedHardest(platform)
  const answers: Answers = { resort: resort ?? catalog[0]!.id, hardest: hardest.get(), saveMaps: true }
  if (!LEVELS.includes(answers.hardest)) answers.hardest = 'intermediate'

  dots.replaceChildren(...STEPS.map(() => document.createElement('i')))
  let at = 0
  const show = async (step: number, forwards = true) => {
    at = step
    const { title, note, build } = STEPS[step]!
    const content = document.createElement('div')
    content.className = `setup-step ${forwards ? 'forwards' : 'backwards'}`
    const heading = document.createElement('h1')
    heading.id = 'setup-title'
    heading.textContent = title
    const line = document.createElement('p')
    line.textContent = note
    content.append(heading, line, await build(answers, platform))
    body.replaceChildren(content)
    back.hidden = step === 0
    next.textContent = step === STEPS.length - 1 ? 'Done' : 'Next'
    ;[...dots.children].forEach((dot, i) => dot.classList.toggle('on', i <= step))
  }

  return new Promise((resolve) => {
    let finished = false
    page.addEventListener('cancel', (event) => event.preventDefault())
    // Browsers may close it anyway, on the back gesture: it comes straight back.
    const stay = () => setTimeout(() => !finished && !page.open && page.showModal(), 0)
    page.addEventListener('close', stay)
    back.addEventListener('click', () => void show(at - 1, false))
    next.addEventListener('click', async () => {
      if (at < STEPS.length - 1) return show(at + 1)
      finished = true
      await hardest.set(answers.hardest)
      await (await savedMapsWanted(platform)).set(answers.saveMaps)
      page.classList.add('leaving')
      setTimeout(() => {
        page.close()
        resolve(answers)
      }, 300)
    })
    void show(0)
    page.showModal()
  })
}
