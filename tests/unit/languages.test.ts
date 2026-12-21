import { afterEach, describe, expect, it } from 'vitest'
import { number, phrase, preferred, setLanguage, t } from '../../app/i18n'
import de from '../../app/languages/de'
import fr from '../../app/languages/fr'
import { allWording } from '../support/wording'

const holes = (text: string) => [...text.matchAll(/\{(\w+)\}/g)].map((match) => match[1]).sort()

describe.each([['French', fr], ['German', de]] as const)('%s', (_, wording: Record<string, string>) => {
  const english = allWording()

  it('has every piece of the app’s wording', () => {
    expect([...english].filter((text) => !(text in wording))).toEqual([])
  })

  it('has nothing the app no longer says', () => {
    expect(Object.keys(wording).filter((text) => !english.has(text))).toEqual([])
  })

  it('keeps every value’s place, and adds none', () => {
    expect(Object.entries(wording).filter(([key, value]) => holes(key).join() !== holes(value).join())).toEqual([])
  })
})

describe('t', () => {
  afterEach(() => setLanguage('en'))

  it('fills in values, in the chosen language', () => {
    expect(t('To {place}', { place: 'Les Brevettes' })).toBe('To Les Brevettes')
    setLanguage('de')
    expect(t('To {place}', { place: 'Les Brevettes' })).toBe('Nach Les Brevettes')
  })

  it('keeps English for wording not translated, rather than showing nothing', () => {
    setLanguage('fr')
    expect(t('Something new')).toBe('Something new')
  })

  it('writes numbers the local way', () => {
    setLanguage('fr')
    expect(number(1.5, 1)).toBe('1,5')
    setLanguage('en')
    expect(number(2350)).toBe('2,350')
  })

  it('translates the words inside a sentence from the core logic too', () => {
    setLanguage('fr')
    expect(phrase({ text: 'A {size}, {feel} {kind}.', vars: { size: 'short', feel: 'gentle', kind: 'green run' } })).toBe('Une piste verte courte et douce.')
    setLanguage('de')
    expect(phrase({ text: 'A {size}, {feel} {kind}.', vars: { size: 'short', feel: 'gentle', kind: 'green run' } })).toBe('Eine kurze, sanfte grüne Piste.')
  })
})

it('picks the first of the phone’s languages that the app speaks', () => {
  expect(preferred(['de-CH', 'fr-FR'])).toBe('de')
  expect(preferred(['es-ES', 'fr-BE'])).toBe('fr')
  expect(preferred(['ja-JP'])).toBe('en')
})
