import { expect, it } from 'vitest'
import { KEEP_PROBLEM, readProblem } from '../../core/problem'
import { answerProblems, type Kept, type Problems } from '../../server/problems'

const memory = () => {
  const kept = new Map<string, Kept>()
  const wakes: number[] = []
  const store: Problems = {
    all: async () => [...kept.values()],
    put: async (problem) => void kept.set(problem.id, problem),
    remove: async (id) => void kept.delete(id),
    wakeAt: async (time) => void wakes.push(time),
  }
  return { store, kept, wakes }
}
const one = { id: '0123456789abcdef', text: ' The map went blank ', written: 5, about: { version: '1' }, errors: ['oops'] }
const ask = (method: string, body?: unknown, key?: string) =>
  new Request('https://relay.test/api/reports', { method, body: body === undefined ? undefined : JSON.stringify(body), headers: key ? { authorization: `Bearer ${key}` } : {} })

it('takes a report once, however often it is sent, and says when to wipe it', async () => {
  const { store, kept, wakes } = memory()
  expect((await answerProblems(ask('POST', one), store, 1000, 'key', null)).status).toBe(200)
  expect((await answerProblems(ask('POST', one), store, 2000, 'key', null)).status).toBe(200)
  expect([...kept.values()]).toEqual([{ ...one, text: 'The map went blank', time: 1000 }])
  expect(wakes).toEqual([1000 + KEEP_PROBLEM])
})

it('lets nobody read or remove them without the key, or at all when there is none', async () => {
  const { store, kept } = memory()
  await answerProblems(ask('POST', one), store, 1000, 'key', null)
  for (const [given, key] of [[undefined, 'key'], ['wrong', 'key'], ['ke', 'key'], ['key', undefined], ['', '']] as const) {
    expect((await answerProblems(ask('GET', undefined, given), store, 2000, key, null)).status).toBe(404)
    expect((await answerProblems(ask('GET', undefined, given), store, 2000, key, one.id)).status).toBe(404)
    expect((await answerProblems(ask('DELETE', undefined, given), store, 2000, key, one.id)).status).toBe(404)
  }
  expect(kept.size).toBe(1)
  const list = await (await answerProblems(ask('GET', undefined, 'key'), store, 2000, 'key', null)).json()
  expect(list.problems).toMatchObject([{ id: one.id, picture: false }])
  expect((await answerProblems(ask('DELETE', undefined, 'key'), store, 2000, 'key', one.id)).status).toBe(200)
  expect(kept.size).toBe(0)
})

it('turns away floods and nonsense', async () => {
  const { store, kept } = memory()
  for (const body of [null, {}, { ...one, id: 'x' }, { ...one, text: '  ' }, { ...one, written: 'now' }]) {
    expect((await answerProblems(ask('POST', body), store, 1, undefined, null)).status).toBe(400)
  }
  for (let i = 0; i < 45; i++) await answerProblems(ask('POST', { ...one, id: i.toString(16).padStart(16, '0') }), store, 1000, undefined, null)
  expect(kept.size).toBe(40)
  expect((await answerProblems(ask('POST', one), store, 1000 + 3_600_001, undefined, null)).status).toBe(200)
})

it('keeps a place or a picture only if they are what they say, and cuts the rest to size', () => {
  const read = readProblem({ ...one, text: 'a'.repeat(5000), errors: Array(9).fill('b'.repeat(900)), at: { lat: 999, lon: 1 }, picture: 'https://elsewhere.example/x.jpg', secret: 1 })!
  expect(read.text).toHaveLength(2000)
  expect(read.errors.map((each) => each.length)).toEqual([400, 400, 400, 400, 400])
  expect(read).not.toHaveProperty('at')
  expect(read).not.toHaveProperty('picture')
  expect(read).not.toHaveProperty('secret')
  expect(readProblem({ ...one, at: { lat: 45, lon: 6 }, picture: 'data:image/jpeg;base64,AAAA' })).toMatchObject({ at: { lat: 45, lon: 6 }, picture: 'data:image/jpeg;base64,AAAA' })
})
