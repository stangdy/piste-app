import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import type { ResortPack } from '../../core/resort'
import { openInWinter } from '../../pipeline/pack'

const read = (name: string) => JSON.parse(readFileSync(`resorts/tignes/${name}`, 'utf8'))
const pack: ResortPack = read('pack.json')
const ways = new Map<number, Record<string, string>>(read('source.json').elements.map((e: { id: number; tags?: Record<string, string> }) => [e.id, e.tags ?? {}]))
const difficulties = (name: string) => [...new Set(pack.graph.edges.filter((edge) => edge.name === name).map((edge) => edge.difficulty))]

describe('what is open in winter', () => {
  it('leaves out off-piste, unpatrolled, disused and summer-only ways', () => {
    expect(openInWinter({ 'piste:type': 'downhill', 'piste:difficulty': 'freeride' })).toBe(false)
    expect(openInWinter({ 'piste:type': 'downhill', 'patrolled': 'no' })).toBe(false)
    expect(openInWinter({ aerialway: 'chair_lift', disused: 'yes' })).toBe(false)
    expect(openInWinter({ aerialway: 't-bar', 'seasonal:winter': 'no' })).toBe(false)
    expect(openInWinter({ 'piste:type': 'downhill', 'piste:difficulty': 'advanced' })).toBe(true)
  })
})

describe('the Tignes map', () => {
  it('has no way on it that is shut in winter or off-piste', () => {
    const shut = pack.graph.edges.filter((edge) => !openInWinter(ways.get(edge.line ?? 0) ?? {}))
    expect(shut.map((edge) => edge.name)).toEqual([])
    for (const name of ['Leisse', 'Panoramic', 'Termignon 1', 'Champagny', 'Rosolin I']) expect(difficulties(name)).toEqual([])
  })

  it('has the resort’s own colours where the map data differs', () => {
    expect(difficulties('Rabotch')).toEqual(['intermediate'])
    expect(difficulties('Combe Folle')).toContain('advanced')
    expect(difficulties('Combe Folle')).not.toContain('intermediate')
    expect(difficulties('Mélèzes')).toEqual(['intermediate'])
    expect(difficulties('Crocus')).toEqual(['advanced'])
    expect(difficulties('Myrtilles')).toEqual(['novice'])
    expect(difficulties('Pitots')).toEqual(['novice'])
  })
})
