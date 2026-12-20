import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import { destination, distance, nearestOnPath } from '../../core/geo'
import type { ResortPack } from '../../core/resort'
import { packScenery, rectangleAround, shareOf, treeLine, treetops, unpackScenery } from '../../core/scenery'
import { decodePng, encodePng } from '../../pipeline/png'

it('comes back from its file as it went in', () => {
  const u16 = (...values: number[]) => Uint16Array.from(values)
  const scenery = {
    trees: { x: u16(1, 65535), y: u16(2, 3), ground: u16(12000, 9000), height: Uint8Array.from([60, 125]) },
    houses: { x: u16(5), y: u16(6), turn: u16(7), long: u16(150), wide: u16(90), low: u16(12000), high: u16(12016), height: u16(95) },
  }
  expect(unpackScenery(packScenery(scenery).buffer as ArrayBuffer)).toEqual(scenery)
  expect(() => unpackScenery(new ArrayBuffer(40))).toThrow('Not a scenery file')
})

it('places things by their share of the box', () => {
  expect(shareOf({ lat: 46, lon: 6 }, [45, 6, 46, 7])).toEqual([0, 0])
  expect(shareOf({ lat: 45, lon: 7 }, [45, 6, 46, 7])).toEqual([1, 1])
  // The web's maps stretch towards the poles, so half-way by latitude is past half-way down.
  expect(shareOf({ lat: 45.5, lon: 6.5 }, [45, 6, 46, 7])[1]).toBeGreaterThan(0.5)
})

it('finds one top for each tree', () => {
  const width = 12
  const values = new Float32Array(width * 12)
  values[4 * width + 4] = 15
  values[4 * width + 5] = 12
  values[8 * width + 8] = 9
  values[8 * width + 9] = 9
  values[3 * width + 9] = 2
  expect(treetops({ width, height: 12, values }, 2, 4, 45)).toEqual([4 * width + 4, 8 * width + 8])
})

it('tells where the trees stop from a scatter of boulders higher up', () => {
  const at = (height: number, count: number) => Array.from({ length: count }, () => height)
  expect(treeLine([...at(1500, 300), ...at(1950, 200), ...at(2150, 40), ...at(2350, 10), ...at(2750, 8)])).toBe(2200)
})

it('fits a rectangle to a building, however it is turned', () => {
  const start = { lat: 45.58, lon: 6.9 }
  for (const turn of [0, 25, 90, 140]) {
    // Compass directions start at north, and turns here at east.
    const right = destination(start, 20, turn + 90)
    const ring = [start, right, destination(right, 8, turn + 180), destination(start, 8, turn + 180)]
    const found = rectangleAround([...ring, start])
    expect(found.long).toBeCloseTo(20, 1)
    expect(found.wide).toBeCloseTo(8, 1)
    expect(Math.abs(((found.turn - turn + 270) % 180) - 90)).toBeLessThan(0.5)
    const middle = destination(destination(start, 10, turn + 90), 4, turn + 180)
    expect(distance(found.centre, middle)).toBeLessThan(0.1)
  }
})

it('reads back its own pictures', () => {
  const pixels = Uint8Array.from({ length: 5 * 3 * 4 }, (_, i) => (i * 37) % 256)
  expect(decodePng(encodePng(5, 3, pixels))).toEqual({ width: 5, height: 3, rgba: pixels })
})

it('has believable trees and buildings, and none on the runs', () => {
  const pack: ResortPack = JSON.parse(readFileSync('resorts/sainte-foy/pack.json', 'utf8'))
  const file = readFileSync('resorts/sainte-foy/scenery.bin')
  const { trees, houses } = unpackScenery(file.buffer.slice(file.byteOffset, file.byteOffset + file.length) as ArrayBuffer)
  expect(trees.x.length).toBeGreaterThan(10_000)
  expect(houses.x.length).toBeGreaterThan(500)
  const runs = pack.graph.edges.filter((edge) => edge.kind === 'run')
  const [south, west, north, east] = pack.terrain
  for (let i = 0; i < trees.x.length; i += 97) {
    expect(trees.ground[i]! / 8).toBeGreaterThan(800)
    expect(trees.ground[i]! / 8).toBeLessThan(2400)
    // Close enough for this: the box is too small for the stretch to matter.
    const at = { lat: north - (trees.y[i]! / 65535) * (north - south), lon: west + (trees.x[i]! / 65535) * (east - west) }
    for (const run of runs) expect(nearestOnPath(at, run.path)!.distance).toBeGreaterThan(6)
  }
})
