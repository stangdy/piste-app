import { expect, it } from 'vitest'
import { createPaceCheck } from '../../core/pace'

const judge = (times: number[]) => {
  const check = createPaceCheck()
  return times.map(check).filter((verdict) => verdict !== null)
}

it('forgives a fast phone the odd stumble', () => {
  expect(judge(Array.from({ length: 180 }, (_, i) => (i % 5 === 0 ? 400 : 16)))).toEqual(['fine', 'fine'])
})

it('accepts a phone saving its battery, at 30 pictures a second', () => {
  expect(judge(Array.from({ length: 90 }, () => 33))).toEqual(['fine'])
})

it('notices a phone that can’t keep up', () => {
  expect(judge(Array.from({ length: 90 }, () => 80))).toEqual(['slow'])
  expect(judge(Array.from({ length: 60 }, () => 80))).toEqual([])
})
