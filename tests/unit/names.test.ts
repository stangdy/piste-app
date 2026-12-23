import { expect, it } from 'vitest'
import { liftName } from '../../core/names'

it('drops the code for a lift’s type from the start of its name', () => {
  expect(liftName('TSD6 Chaudannes')).toBe('Chaudannes')
  expect(liftName('TKE Grande Parei')).toBe('Grande Parei')
  expect(liftName('TSF3 Col des Vés')).toBe('Col des Vés')
  expect(liftName('TKD1 Col du Palet')).toBe('Col du Palet')
})

it('drops the “des” or “du” the code leaves behind', () => {
  expect(liftName('TCD10 des Boisses')).toBe('Boisses')
  expect(liftName('TCD8 des Brévières')).toBe('Brévières')
})

it('leaves names without a code alone', () => {
  for (const name of ['Grand Plan', 'Tovière', 'Termignon 1', 'Rosolin II', 'Funiculaire Perce-Neige', 'des Ecureuils']) expect(liftName(name)).toBe(name)
})
