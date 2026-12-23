import { expect, it } from 'vitest'
import { shortCredit } from '../../core/credit.ts'

it('names each owner once, briefly', () => {
  expect(shortCredit(['© OpenStreetMap contributors (ODbL)', 'Heights and roads © IGN', 'Imagery © IGN'])).toBe('© OpenStreetMap · © IGN')
})

it('keeps a credit with no © sign as it is', () => {
  expect(shortCredit(['Official map © Some Resort / Maker', 'Drawn by hand'])).toBe('© Some Resort / Maker · Drawn by hand')
})
