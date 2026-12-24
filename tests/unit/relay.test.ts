import { describe, expect, it } from 'vitest'
import { KEEP, WATCH } from '../../core/friends'
import { answer, forApp, preflight, type Group, type Store } from '../../server/relay'

const DAY = 24 * 60 * 60 * 1000
const memory = () => {
  let kept: Group | null | 'ended' = null
  const wakes: number[] = []
  const store: Store = {
    read: async () => kept,
    write: async (group) => void (kept = group),
    end: async () => void (kept = 'ended'),
    wakeAt: async (time) => void wakes.push(time),
  }
  return { store, wakes, kept: () => (kept === null || kept === 'ended' ? [] : kept.members), state: () => kept }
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
  expect(read).toEqual({ now: 5000, until: 1000 + 7 * DAY, friends: [{ id: sam.id, name: 'Sam', at: sam.at, time: 1000 }] })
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

it('lasts as long as whoever started it asked, and then is gone for good', async () => {
  const { store, wakes, state } = memory()
  await answer(ask('POST', { ...sam, until: 1000 + 2 * DAY }), store, 1000)
  // Later phones can't change it.
  await answer(ask('POST', { ...sam, secret: 'c'.repeat(32), id: 'd'.repeat(12), until: null }), store, 2000)
  expect((await (await answer(ask('GET'), store, 3000)).json()).until).toBe(1000 + 2 * DAY)
  expect(wakes).toEqual([1000 + DAY, 2000 + DAY])
  expect((await answer(ask('GET'), store, 1000 + 2 * DAY)).status).toBe(410)
  expect(state()).toBe('ended')
  // Its code can't be started again.
  expect((await answer(ask('POST', sam), store, 1000 + 3 * DAY)).status).toBe(410)
})

it('can have no end, but not one in the past or years away', async () => {
  const forever = memory()
  await answer(ask('POST', { ...sam, until: null }), forever.store, 1000)
  expect((await (await answer(ask('GET'), forever.store, 1000 + 400 * DAY)).json()).until).toBeNull()
  for (const until of [500, 1000 + 400 * DAY, 'soon']) {
    expect((await answer(ask('POST', { ...sam, until }), memory().store, 1000)).status).toBe(400)
  }
})

it('can be started before anyone has a position, and says nothing of an end until then', async () => {
  const { store, wakes } = memory()
  expect((await (await answer(ask('GET'), store, 1000)).json()).until).toBeUndefined()
  expect((await answer(ask('POST', { start: true }), store, 1000)).status).toBe(200)
  expect(wakes).toEqual([1000 + 7 * DAY])
  // Starting it again changes nothing.
  expect((await answer(ask('POST', { start: true, until: null }), store, 2000)).status).toBe(400)
  expect((await (await answer(ask('GET'), store, 3000)).json()).until).toBe(1000 + 7 * DAY)
})

it('tells only the one being watched live, by name, for as long as someone is watching', async () => {
  const { store } = memory()
  const alex = { secret: 'c'.repeat(32), id: 'd'.repeat(12), name: 'Alex', at: { lat: 45.6, lon: 6.9 } }
  const post = async (who: object, time: number) => (await answer(ask('POST', who), store, time)).json()
  await post(alex, 1000)
  expect((await post({ ...sam, watch: alex.id }, 2000)).watchers).toEqual([])
  expect((await post(alex, 3000)).watchers).toEqual(['Sam'])
  // Nothing about it reaches the rest of the group.
  const read = await (await answer(ask('GET'), store, 3000)).json()
  expect(JSON.stringify(read)).not.toMatch(/watch/)
  // Over once Sam looks elsewhere, or is no longer heard from.
  expect((await post(alex, 2000 + WATCH)).watchers).toEqual([])
  await post({ ...sam, watch: alex.id }, 60_000)
  await post(sam, 61_000)
  expect((await post(alex, 62_000)).watchers).toEqual([])
  // Nobody watches themselves, and nonsense is left out.
  expect((await post({ ...sam, watch: sam.id }, 63_000)).watchers).toEqual([])
  expect((await answer(ask('POST', { ...sam, watch: 7 }), store, 64_000)).status).toBe(200)
})

describe('the iPhone app', () => {
  const APP = 'capacitor://localhost'
  const asked = (method: string, origin?: string) => new Request('https://relay.test/api/friends/ABC', { method, headers: origin ? { origin } : {} })

  it('may check before sending, and others may not', () => {
    expect(preflight(asked('GET'))).toBeNull()
    expect(preflight(asked('OPTIONS', APP))?.status).toBe(204)
    expect(preflight(asked('OPTIONS', APP))?.headers.get('access-control-allow-origin')).toBe(APP)
    expect(preflight(asked('OPTIONS', 'https://elsewhere.example'))?.status).toBe(403)
  })

  it('can read answers, and other sites still cannot', async () => {
    const plain = new Response('{}', { status: 200 })
    const toApp = forApp(asked('GET', APP), plain)
    expect(toApp.headers.get('access-control-allow-origin')).toBe(APP)
    expect(await toApp.text()).toBe('{}')
    expect(forApp(asked('GET', 'https://elsewhere.example'), new Response('{}')).headers.get('access-control-allow-origin')).toBeNull()
    expect(forApp(asked('GET'), new Response('{}')).headers.get('access-control-allow-origin')).toBeNull()
  })
})
