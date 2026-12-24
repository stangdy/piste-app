import { expect, it } from 'vitest'
import { isMine, isNews, KEEP_PROBLEM, readProblem, stepsSoFar, withAnswers, type Mine } from '../../core/problem'
import { answerProblems, answerStatus, type Kept, type Problems } from '../../server/problems'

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

it('tells whoever knows its id how a report is getting on, and nothing it says', async () => {
  const { store } = memory()
  await answerProblems(ask('POST', one), store, 1000, 'key', null)
  const status = async (ids: unknown) => (await answerStatus(ask('POST', { ids }), store)).json()
  expect(await status([one.id, 'f'.repeat(16)])).toEqual({ answers: { [one.id]: { state: 'received', at: 1000, steps: [{ state: 'received', at: 1000 }] } } })
  expect(await status([])).toEqual({ answers: {} })
  for (const [given, key] of [[undefined, 'key'], ['wrong', 'key'], ['key', undefined]] as const) {
    expect((await answerProblems(ask('PUT', { state: 'fixed' }, given), store, 2000, key, one.id)).status).toBe(404)
  }
  expect((await answerProblems(ask('PUT', { state: 'nonsense' }, 'key'), store, 2000, 'key', one.id)).status).toBe(400)
  expect((await answerProblems(ask('PUT', { state: 'fixed', reply: ' Thank you ' }, 'key'), store, 2000, 'key', one.id)).status).toBe(200)
  expect(await status([one.id])).toEqual({ answers: { [one.id]: { state: 'fixed', reply: 'Thank you', at: 2000, steps: [{ state: 'received', at: 1000 }, { state: 'fixed', at: 2000 }] } } })
  // Other words, the same state: no new step. Another state: one more.
  await answerProblems(ask('PUT', { state: 'fixed', reply: 'Thanks' }, 'key'), store, 2500, 'key', one.id)
  await answerProblems(ask('PUT', { state: 'closed', reply: 'Bye' }, 'key'), store, 2700, 'key', one.id)
  expect((await status([one.id])).answers[one.id].steps).toEqual([{ state: 'received', at: 1000 }, { state: 'fixed', at: 2000 }, { state: 'closed', at: 2700 }])
  await answerProblems(ask('PUT', { state: 'fixed', reply: 'Thank you' }, 'key'), store, 2900, 'key', one.id)
  // Sent again, as its answer was lost, it keeps what was said about it.
  await answerProblems(ask('POST', one), store, 3000, 'key', null)
  expect(await status([one.id])).toMatchObject({ answers: { [one.id]: { state: 'fixed' } } })
  for (const ids of ['all', undefined, Array(31).fill(one.id)]) expect((await answerStatus(ask('POST', { ids }), store)).status).toBe(400)
  expect((await answerStatus(ask('GET'), store)).status).toBe(405)
})

it('knows what is news to whoever reported it', () => {
  const mine: Mine = { id: one.id, text: 'a', written: 1, sent: false, answer: null, seen: 0 }
  expect(isNews(mine)).toBe(false)
  const [got] = withAnswers([mine], { [one.id]: { state: 'received', at: 5 } })
  expect(got).toMatchObject({ sent: true, answer: { state: 'received' } })
  expect(isNews(got!)).toBe(false)
  // An answer from before steps were kept has only its last.
  expect(stepsSoFar({ state: 'fixed', at: 9 }, 5)).toEqual([{ state: 'received', at: 5 }, { state: 'fixed', at: 9 }])
  const steps = [{ state: 'received', at: 5 }, { state: 'odd', at: 6 }, { state: 'looking' }, { state: 'fixed', at: 9 }]
  expect(withAnswers([mine], { [one.id]: { state: 'fixed', at: 9, steps } })[0]!.answer!.steps).toEqual([steps[0], steps[3]])
  const [fixed] = withAnswers([got!], { [one.id]: { state: 'fixed', reply: 'Done', at: 9 } })
  expect(isNews(fixed!)).toBe(true)
  expect(isNews({ ...fixed!, seen: 9 })).toBe(false)
  // Wiped by then, or nonsense: as it was.
  for (const said of [{}, null, 'x', { [one.id]: { state: 'odd', at: 10 } }, { [one.id]: { state: 'fixed' } }]) expect(withAnswers([fixed!], said)).toEqual([fixed])
  expect(isMine([mine, fixed])).toBe(true)
  for (const bad of [null, [{}], [{ ...mine, seen: 'x' }], [{ ...mine, answer: { state: 'fixed' } }]]) expect(isMine(bad)).toBe(false)
})
