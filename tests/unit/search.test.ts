import { expect, it } from 'vitest'
import { findByName, plain, remember } from '../../core/search'

const names = (...all: string[]) => all.map((name) => ({ name }))

it('finds names however they are typed', () => {
  expect(plain('Col de l’Aiguille')).toBe("col de l'aiguille")
  expect(findByName(names('Col de l’Aiguille', 'Plan Bois'), "col de l'aig", 5)).toEqual(names('Col de l’Aiguille'))
  expect(findByName(names('Crêt'), 'cret', 5)).toEqual(names('Crêt'))
})

it('puts names that start with it first, and keeps to the most asked for', () => {
  expect(findByName(names('L’Aiguille', 'Aiguille', 'Col de l’Aiguille'), 'aig', 2)).toEqual(names('Aiguille', 'L’Aiguille'))
})

it('finds nothing for nothing', () => {
  expect(findByName(names('Aiguille'), '  ', 5)).toEqual([])
})

it('remembers the latest first, once each, and forgets the oldest', () => {
  expect(remember(['a', 'b', 'c'], 'b', 3)).toEqual(['b', 'a', 'c'])
  expect(remember(['a', 'b', 'c'], 'd', 3)).toEqual(['d', 'a', 'b'])
  expect(remember([], 'a', 3)).toEqual(['a'])
})
