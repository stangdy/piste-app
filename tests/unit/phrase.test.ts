import { expect, it } from 'vitest'
import { english } from '../../core/phrase'

it('fills in the values, and leaves a missing one showing', () => {
  expect(english({ text: '{hours} h {minutes} min ago', vars: { hours: 1, minutes: 20 } })).toBe('1 h 20 min ago')
  expect(english({ text: 'just now' })).toBe('just now')
  expect(english({ text: 'From {where}', vars: {} })).toBe('From {where}')
})
