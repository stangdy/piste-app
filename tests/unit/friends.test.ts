import { expect, it } from 'vitest'
import { english } from '../../core/phrase'
import { ago, current, friendsHash, KEEP, MOST, newCode, readCode, readReport, showCode, take, visible, type Member } from '../../core/friends'

const secret = (n: number) => n.toString(16).padStart(32, '0')
const report = (n: number, name = `Friend ${n}`) => ({ secret: secret(n), id: n.toString(16).padStart(12, '0'), name, at: { lat: 45.6, lon: 6.9 } })

it('makes codes that can be read back however they are typed, or from a link', () => {
  const code = newCode(() => 0.5)
  expect(code).toMatch(/^[2-9A-Z]{8}$/)
  expect(readCode(code)).toBe(code)
  expect(readCode(showCode('ABCD2345').toLowerCase())).toBe('ABCD2345')
  expect(readCode(`https://example.com/${friendsHash('ABCD2345')}`)).toBe('ABCD2345')
  // Letters easily mistaken for numbers are never used.
  expect(readCode('abcd-2io5')).toBeNull()
  expect(readCode('ABCD-2345-X')).toBeNull()
  expect(readCode('#pin=1,2')).toBeNull()
})

it('checks everything a stranger might send', () => {
  expect(readReport(report(1, '  Sam \n'))).toEqual({ ...report(1), name: 'Sam' })
  expect(readReport({ ...report(1), name: '   ' })).toBeNull()
  expect(readReport({ ...report(1), secret: 'short' })).toBeNull()
  expect(readReport({ ...report(1), at: { lat: 95, lon: 0 } })).toBeNull()
  expect(readReport({ ...report(1), at: { lat: '45', lon: 6 } })).toBeNull()
  expect(readReport(null)).toBeNull()
  expect(readReport({ ...report(1), at: { lat: 45.1234567, lon: 6.7654321 } })!.at).toEqual({ lat: 45.12346, lon: 6.76543 })
})

it('keeps one place for each phone, for a day, and never shows secrets', () => {
  let group: Member[] = []
  group = take(group, report(1, 'Sam'), 1000)!
  group = take(group, report(2, 'Alex'), 2000)!
  group = take(group, { ...report(1, 'Sam'), at: { lat: 45.7, lon: 7 } }, 3000)!
  expect(group).toHaveLength(2)
  expect(visible(group, 4000)).toEqual([
    { id: report(1).id, name: 'Sam', at: { lat: 45.7, lon: 7 }, time: 3000 },
    { id: report(2).id, name: 'Alex', at: { lat: 45.6, lon: 6.9 }, time: 2000 },
  ])
  expect(JSON.stringify(visible(group, 4000))).not.toContain(secret(1))
  expect(current(group, 2000 + KEEP)).toHaveLength(1)
  expect(visible(group, 3000 + KEEP)).toEqual([])
})

it('turns people away from a full group, but still lets those in it move', () => {
  let group: Member[] = []
  for (let n = 1; n <= MOST; n++) group = take(group, report(n), n)!
  expect(take(group, report(MOST + 1), 100)).toBeNull()
  expect(take(group, report(1), 100)).toHaveLength(MOST)
})

it('says how long ago', () => {
  const say = (milliseconds: number) => english(ago(milliseconds))
  expect(say(20_000)).toBe('just now')
  expect(say(-5000)).toBe('just now')
  expect(say(12 * 60_000)).toBe('12 min ago')
  expect(say(80 * 60_000)).toBe('1 h 20 min ago')
  expect(say(5 * 3600_000 + 60_000)).toBe('5 h ago')
  expect(ago(12 * 60_000)).toEqual({ text: '{minutes} min ago', vars: { minutes: 12 } })
})
