import { createExpression, latest } from '@maplibre/maplibre-gl-style-spec'
import { expect, it } from 'vitest'
import { ROUTE_NAMES } from '../../app/views/layers'

it('keeps a lift’s name in capitals when it is selected or on a route, and a run’s as it is', () => {
  const layout = ROUTE_NAMES(14, 17).layout as Record<string, unknown>
  const made = createExpression(layout['text-transform'] as never, latest.layout_symbol['text-transform'] as never)
  if (made.result !== 'success') throw new Error('not an expression')
  const of = (kind: string) => made.value.evaluate({ zoom: 15 }, { type: 2, properties: { kind } } as never)
  expect(of('lift')).toBe('uppercase')
  expect(of('run')).toBe('none')
})
