import type { Phrase } from '../core/phrase.ts'
import type { Platform } from './platform/types.ts'
import { load } from './saved.ts'
export { en } from '../core/phrase.ts'
import de from './languages/de.ts'
import fr from './languages/fr.ts'

/** The languages the app speaks, each in its own words. */
export const LANGUAGES = { en: 'English', fr: 'Français', de: 'Deutsch' } as const
export type Language = keyof typeof LANGUAGES
export const isLanguage = (value: unknown): value is Language => typeof value === 'string' && value in LANGUAGES

/** Each language's wording, looked up by the English. English needs none. */
const WORDING: Record<Language, Record<string, string>> = { en: {}, fr, de }

let current: Language = 'en'

/** The first of the device's languages the app speaks, or English. */
export function preferred(languages: readonly string[]): Language {
  for (const tag of languages) {
    const base = tag.toLowerCase().split('-')[0]
    if (isLanguage(base)) return base
  }
  return 'en'
}

export const language = () => current

export function setLanguage(next: Language) {
  current = next
  if (typeof document !== 'undefined') document.documentElement.lang = next
}

/**
 * The English in the chosen language, with each {name} filled in. Wording not translated yet
 * stays in English rather than showing nothing.
 */
export function t(english: string, vars: Record<string, string | number> = {}): string {
  const wording = WORDING[current][english] ?? english
  return wording.replace(/\{(\w+)\}/g, (_, name: string) => {
    const value = vars[name]
    return value === undefined ? `{${name}}` : typeof value === 'number' ? number(value) : value
  })
}

/** A sentence from the core logic. Values that are words are translated too. */
export const phrase = ({ text, vars = {} }: Phrase): string =>
  t(text, Object.fromEntries(Object.entries(vars).map(([name, value]) => [name, typeof value === 'string' ? t(value) : value])))

/** A number written the local way: 1.5 in English, 1,5 in French and German. */
/** How dates and numbers are written: British English, the way the app has always written them. */
export const locale = () => (current === 'en' ? 'en-GB' : current)

export const number = (value: number, digits?: number) =>
  new Intl.NumberFormat(locale(), digits === undefined ? {} : { minimumFractionDigits: digits, maximumFractionDigits: digits }).format(value)

const ATTRIBUTES = ['aria-label', 'placeholder', 'title', 'alt'] as const

/** The page's own English, kept so that it can be translated again into another language. */
const englishText = new WeakMap<Node, string>()
const englishAttributes = new WeakMap<Element, Map<string, string>>()

/** Translates the page's fixed wording: text, and the labels screen readers use. */
export function translatePage(root: ParentNode = document.body) {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const text = englishText.get(node) ?? node.nodeValue ?? ''
    const trimmed = text.trim()
    if (!trimmed) continue
    const found = current === 'en' ? trimmed : WORDING[current][trimmed.replace(/\s+/g, ' ')]
    if (!found) continue
    englishText.set(node, text)
    node.nodeValue = text.replace(trimmed, found)
  }
  for (const element of root.querySelectorAll<HTMLElement>(ATTRIBUTES.map((name) => `[${name}]`).join(','))) {
    const kept = englishAttributes.get(element) ?? new Map<string, string>()
    for (const name of ATTRIBUTES) {
      const value = kept.get(name) ?? element.getAttribute(name)
      const found = value && (current === 'en' ? value : WORDING[current][value])
      if (!value || !found) continue
      kept.set(name, value)
      element.setAttribute(name, found)
    }
    englishAttributes.set(element, kept)
  }
}

/** Their choice of language, kept between visits; until they choose, their phone's. */
export const savedLanguage = (platform: Platform) => load(platform, 'language', preferred(platform.device.languages()), isLanguage)
