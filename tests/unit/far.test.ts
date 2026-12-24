import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import { farBox } from '../../core/far'
import type { ResortPack } from '../../core/resort'

it.each(readdirSync('resorts'))('the mountains around %s are drawn, well past its own picture', (id) => {
  const { terrain }: ResortPack = JSON.parse(readFileSync(`resorts/${id}/pack.json`, 'utf8'))
  const [south, west, north, east] = farBox(terrain)
  expect(south).toBeLessThan(terrain[0] - 0.1)
  expect(west).toBeLessThan(terrain[1] - 0.1)
  expect(north).toBeGreaterThan(terrain[2] + 0.1)
  expect(east).toBeGreaterThan(terrain[3] + 0.1)
  expect(existsSync(`resorts/${id}/far.webp`)).toBe(true)
})
