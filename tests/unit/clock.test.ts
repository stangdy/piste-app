import { expect, it } from 'vitest'
import { clockIn, dateIn, minuteOfDay, startOfDay } from '../../core/clock'

const PARIS = 'Europe/Paris'

it('tells the resort’s time, an hour ahead of London in winter and two of UTC in summer', () => {
  const noonUtc = Date.UTC(2027, 0, 5, 12, 0)
  expect(clockIn(PARIS, noonUtc)).toBe('13:00')
  expect(clockIn('Europe/London', noonUtc)).toBe('12:00')
  expect(clockIn(PARIS, Date.UTC(2027, 6, 5, 12, 0))).toBe('14:00')
  expect(minuteOfDay(PARIS, noonUtc)).toBe(13 * 60)
})

it('starts the resort’s day at its own midnight, even late at night in London', () => {
  // 23:30 in London on 4 January is already 00:30 on the 5th in France.
  const late = Date.UTC(2027, 0, 4, 23, 30)
  expect(dateIn(PARIS, late)).toBe('2027-01-05')
  expect(startOfDay(PARIS, late)).toBe(Date.UTC(2027, 0, 4, 23, 0))
  // The night the clocks go forward.
  expect(startOfDay(PARIS, Date.UTC(2027, 2, 28, 12))).toBe(Date.UTC(2027, 2, 27, 23, 0))
  expect(startOfDay(PARIS, Date.UTC(2027, 2, 29, 12))).toBe(Date.UTC(2027, 2, 28, 22, 0))
})
