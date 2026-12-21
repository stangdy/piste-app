import { describe, expect, it } from 'vitest'
import { clockOf, hoursOn, liftNow } from '../../core/lift-hours.ts'
import type { LiftSeason } from '../../core/resort.ts'

const SEASONS: LiftSeason[] = [
  { from: '2026-12-12', to: '2027-01-31', lifts: { Top: ['09:00-16:30'], Lunch: ['10:30-12:30', '14:00-17:00'] } },
  { from: '2027-02-01', to: '2027-04-04', lifts: { Top: ['09:00-17:00'] } },
]

describe('hoursOn', () => {
  it('finds the season, and each lift’s spells in minutes', () => {
    expect(hoursOn(SEASONS, 'Top', '2027-01-03')).toEqual([[540, 990]])
    expect(hoursOn(SEASONS, 'Top', '2027-03-01')).toEqual([[540, 1020]])
    expect(hoursOn(SEASONS, 'Lunch', '2026-12-12')).toEqual([[630, 750], [840, 1020]])
  })

  it('knows when nothing runs, and when nobody knows', () => {
    expect(hoursOn(SEASONS, 'Top', '2027-05-01')).toEqual([])
    expect(hoursOn(SEASONS, 'Lunch', '2027-03-01')).toBeNull()
    expect(hoursOn(null, 'Top', '2027-01-03')).toBeNull()
  })
})

describe('liftNow', () => {
  const lunch = hoursOn(SEASONS, 'Lunch', '2027-01-03')

  it('goes by the hours when the resort says nothing', () => {
    expect(liftNow(lunch, 600)).toEqual({ state: 'closed', opens: 630, live: false })
    expect(liftNow(lunch, 700)).toEqual({ state: 'open', closes: 750, live: false })
    expect(liftNow(lunch, 800)).toEqual({ state: 'closed', opens: 840, live: false })
    expect(liftNow(lunch, 1020)).toEqual({ state: 'closed', opens: null, live: false })
    expect(liftNow(null, 700)).toEqual({ state: 'unknown' })
  })

  it('believes the resort over the timetable', () => {
    expect(liftNow(lunch, 700, 'closed')).toEqual({ state: 'closed', opens: null, live: true })
    expect(liftNow(lunch, 700, 'hold')).toEqual({ state: 'hold', live: true })
    expect(liftNow(lunch, 800, 'open')).toEqual({ state: 'open', closes: 1020, live: true })
  })

  it('writes the time as a clock does', () => {
    expect(clockOf(545)).toBe('09:05')
    expect(clockOf(1020)).toBe('17:00')
  })
})
