import { expect, it } from 'vitest'
import { KEEP, type Member } from '../../core/friends'
import { answer, type Store } from '../../server/relay'

const memory = () => {
  let kept: Member[] = []
  const wakes: number[] = []
  const store: Store = { read: async () => kept, write: async (members) => void (kept = members), wakeAt: async (time) => void wakes.push(time) }
  return { store, wakes, kept: () => kept }
}
const sam = { secret: 'a'.repeat(32), id: 'b'.repeat(12), name: 'Sam', at: { lat: 45.6, lon: 6.9 } }
const ask = (method: string, body?: unknown) =>
  new Request('https://relay.test/api/friends/ABCD2345', { method, body: body === undefined ? undefined : JSON.stringify(body) })

it('takes a position, shows it to the group without its secret, and asks to be woken to wipe it', async () => {
  const { store, wakes } = memory()
  const sent = await answer(ask('POST', sam), store, 1000)
  expect(sent.status).toBe(200)
  expect(sent.headers.get('cache-control')).toBe('no-store')
  const read = await (await answer(ask('GET'), store, 5000)).json()
  expect(read).toEqual({ now: 5000, friends: [{ id: sam.id, name: 'Sam', at: sam.at, time: 1000 }] })
  expect(JSON.stringify(read)).not.toContain(sam.secret)
  expect(wakes).toEqual([1000 + KEEP])
  expect((await (await answer(ask('GET'), store, 1000 + KEEP)).json()).friends).toEqual([])
})

it('turns away anything that is not a position, and lets people leave', async () => {
  const { store, kept } = memory()
  expect((await answer(ask('POST', { ...sam, secret: 'x' }), store, 1)).status).toBe(400)
  expect((await answer(new Request('https://relay.test/', { method: 'POST', body: 'x'.repeat(5000) }), store, 1)).status).toBe(400)
  expect((await answer(ask('PUT', sam), store, 1)).status).toBe(405)
  await answer(ask('POST', sam), store, 1)
  // Someone else can't take them out without their secret.
  await answer(ask('DELETE', { secret: 'c'.repeat(32) }), store, 2)
  expect(kept()).toHaveLength(1)
  await answer(ask('DELETE', { secret: sam.secret }), store, 3)
  expect(kept()).toEqual([])
})
