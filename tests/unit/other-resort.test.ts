import { expect, it } from 'vitest'
import { otherResortAt, type Box } from '../../core/resort'

// Two made-up resorts side by side.
const resorts: { id: string; bbox: Box }[] = [
  { id: 'north', bbox: [46, 7, 46.1, 7.1] },
  { id: 'south', bbox: [45.8, 7, 45.9, 7.1] },
]

it('names the other resort they are in', () => {
  expect(otherResortAt({ lat: 45.85, lon: 7.05 }, resorts, 'north')).toBe('south')
})

it('says nothing while they are in the one shown', () => {
  expect(otherResortAt({ lat: 46.05, lon: 7.05 }, resorts, 'north')).toBeNull()
})

it('says nothing when they are in neither', () => {
  expect(otherResortAt({ lat: 45.95, lon: 7.05 }, resorts, 'north')).toBeNull()
})

it('keeps to the one shown where two overlap', () => {
  const overlapping: { id: string; bbox: Box }[] = [...resorts, { id: 'both', bbox: [45.85, 7, 46.05, 7.1] }]
  expect(otherResortAt({ lat: 46.02, lon: 7.05 }, overlapping, 'north')).toBeNull()
  expect(otherResortAt({ lat: 45.95, lon: 7.05 }, overlapping, 'north')).toBe('both')
})
