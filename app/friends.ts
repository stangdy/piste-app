import { clockIn } from '../core/clock.ts'
import { locale, phrase, t } from './i18n.ts'
import { ago, friendsHash, newCode, readCode, showCode, type Friend } from '../core/friends.ts'
import { distance, insideBox } from '../core/geo.ts'
import { tidyName } from '../core/pin-link.ts'
import type { ResortPack } from '../core/resort.ts'
import type { Fix, LatLon } from '../core/types.ts'
import { byId, sharedLink } from './dom.ts'
import type { Platform } from './platform/types.ts'
import { load } from './saved.ts'
import type { Switcher } from './views/switcher.ts'
import { metres } from './words.ts'

/** How often to send and fetch while the app is open. Milliseconds. */
const EVERY = 30_000
/** Out of sight, where the phone allows it, send after moving this far, and no more often than EVERY. Metres. */
const MOVED = 50
/** Older than this, a friend is drawn faded. Milliseconds. */
const OLD = 10 * 60_000

interface Membership {
  code: string
  name: string
  /** Only this phone knows it, so only this phone can move or remove its place. */
  secret: string
  id: string
  sharing: boolean
  /** When the group ends, null for never, or undefined until the relay has said. */
  until?: number | null
}
const isMembership = (value: unknown): value is Membership | null =>
  value === null ||
  (typeof value === 'object' && ['code', 'name', 'secret', 'id'].every((key) => typeof (value as Record<string, unknown>)[key] === 'string'))

const DAY = 24 * 60 * 60 * 1000
/** A day and time in words, such as “Sun 28 Dec at 14:30”, by the resort's clocks. */
const when = (time: number, zone: string) =>
  t('{date} at {time}', { date: new Date(time).toLocaleDateString(locale(), { weekday: 'short', day: 'numeric', month: 'short', timeZone: zone }), time: clockIn(zone, time) })

const hex = (bytes: number) => Array.from(crypto.getRandomValues(new Uint8Array(bytes)), (byte) => byte.toString(16).padStart(2, '0')).join('')
const random = () => crypto.getRandomValues(new Uint32Array(1))[0]! / 2 ** 32

interface Surroundings {
  platform: Platform
  pack: ResortPack
  views: Switcher
  /** Where they really are, whatever a preview shows. */
  real: () => Fix | null
  /** Shows a friend's place, with the way there. */
  show: (friend: { name: string; at: LatLon }) => void
  say: (text: string, symbol?: string) => void
}

/**
 * Friends: a group shares where each of them is, through a small relay that keeps
 * no accounts and wipes everything after a day. While the app is open, and, where the
 * phone allows it, with the app out of sight too.
 */
export async function setUpFriends({ platform, pack, views, real, show, say }: Surroundings) {
  const saved = await load<Membership | null>(platform, 'friends', null, isMembership)
  const dialog = byId('friends') as HTMLDialogElement
  const nameBox = byId('friends-name') as HTMLInputElement
  const codeBox = byId('friends-code') as HTMLInputElement
  const sharing = byId('friends-sharing') as HTMLInputElement
  const note = byId('friends-note')
  if (platform.location.watchAlways) {
    byId('friends-intro').textContent = t('See each other on the map. While you share, where you are is sent even with your phone locked, and wiped after a day. No account needed.')
  }
  let online = false
  let friends: Friend[] = []
  /** The relay's clock less this phone's. */
  let skew = 0
  let trouble = ''

  // The installed app is told where the relay is; the website has it at home.
  const address = (code: string) => `${import.meta.env.VITE_RELAY ?? import.meta.env.BASE_URL}api/friends/${code}`
  const send = async (method: 'GET' | 'POST' | 'DELETE', body?: unknown) => {
    const me = saved.get()
    if (!me) return
    try {
      const response = await fetch(address(me.code), { method, body: body === undefined ? undefined : JSON.stringify(body), headers: body !== undefined ? { 'content-type': 'application/json' } : {}, cache: 'no-store' })
      if (response.status === 409) return void (trouble = t('That group is full.'))
      if (response.status === 410) {
        friends = []
        await saved.set(null)
        return void (trouble = t('Group {code} has ended.', { code: showCode(me.code) }))
      }
      if (!response.ok) return void (trouble = t('Couldn’t reach your friends just now.'))
      const answer = (await response.json()) as { now: number; until?: number | null; friends: Friend[] }
      skew = answer.now - Date.now()
      if (answer.until !== undefined && saved.get() === me && me.until !== answer.until) await saved.set({ ...me, until: answer.until })
      friends = answer.friends.filter(({ id }) => id !== me.id)
      trouble = ''
    } catch {
      trouble = t('Couldn’t reach your friends just now.')
    }
  }

  /** Out of sight, where the phone allows it, keeps sending where they are. */
  let stopAlways: (() => void) | null = null
  let sentAt = 0
  const keepSharing = () => {
    const me = saved.get()
    const wanted = Boolean(me?.sharing && platform.location.watchAlways)
    if (!wanted) {
      stopAlways?.()
      stopAlways = null
      return
    }
    stopAlways ??= platform.location.watchAlways!(
      MOVED,
      (fix) => {
        // In sight, the timer below does this.
        const now = Date.now()
        const me = saved.get()
        if (document.visibilityState === 'visible' || !me?.sharing || now - sentAt < EVERY) return
        sentAt = now
        void send('POST', { secret: me.secret, id: me.id, name: me.name, at: { lat: fix.lat, lon: fix.lon } })
      },
      () => {},
    )
  }

  const draw = () => {
    keepSharing()
    const me = saved.get()
    const now = Date.now() + skew
    views.showFriends(me ? friends.filter(({ at }) => insideBox(at, pack.bbox)).map(({ id, name, at, time }) => ({ id, name, at, old: now - time > OLD })) : [])
    byId('friends-out').hidden = me !== null
    byId('friends-in').hidden = me === null
    if (!me) return void (note.textContent = trouble)
    byId('friends-ends').textContent =
      me.until === null ? t('No end date. Leave the group when you’re done.') : me.until === undefined ? '' : t('Ends {when}. Everything in it is then wiped.', { when: when(me.until - skew, pack.timeZone) })
    byId('friends-group').textContent = showCode(me.code)
    sharing.checked = me.sharing
    const fix = real()
    byId('friends-list').replaceChildren(
      ...friends.map((friend) => {
        const item = document.createElement('li')
        const button = document.createElement('button')
        button.type = 'button'
        const dot = document.createElement('i')
        dot.textContent = [...friend.name][0]!.toUpperCase()
        const words = document.createElement('span')
        const name = document.createElement('b')
        name.textContent = friend.name
        const detail = document.createElement('small')
        const far = fix ? ' · ' + t('{distance} away', { distance: metres(distance(fix, friend.at)) }) : ''
        detail.textContent = `${phrase(ago(now - friend.time))}${insideBox(friend.at, pack.bbox) ? far : ' · ' + t('not at the resort')}`
        words.append(name, detail)
        button.append(dot, words)
        button.addEventListener('click', () => go(friend))
        item.append(button)
        return item
      }),
    )
    note.textContent = !online
      ? t('You’re offline: showing where friends were.')
      : trouble || t(friends.length === 0 ? 'No one else yet. Invite friends with the button above.' : !me.sharing ? 'You’re hidden. They can’t see you.' : platform.location.watchAlways ? 'They see you, even with your phone locked.' : 'They see you while this app is open.')
  }

  /** Sends where they are, if they share it, and fetches everyone else. */
  let busy = false
  const update = async () => {
    const me = saved.get()
    if (!me || !online || busy || document.visibilityState !== 'visible') return draw()
    busy = true
    const fix = real()
    await (me.sharing && fix ? send('POST', { secret: me.secret, id: me.id, name: me.name, at: { lat: fix.lat, lon: fix.lon } }) : send('GET'))
    busy = false
    draw()
  }
  setInterval(() => void update(), EVERY)
  document.addEventListener('visibilitychange', () => void update())
  platform.connectivity.watch((now) => {
    online = now
    void update()
  })

  const go = (friend: Friend) => {
    if (!insideBox(friend.at, pack.bbox)) return say(t('{name} isn’t at the resort.', { name: friend.name }))
    dialog.close()
    show({ name: friend.name, at: friend.at })
  }
  // Their dots on the map are buttons too.
  document.addEventListener('click', (event) => {
    const id = (event.target as Element | null)?.closest<HTMLElement>('.friend')?.dataset['friend']
    const friend = friends.find((each) => each.id === id)
    if (friend) go(friend)
  })

  const enter = async (code: string, until?: number | null) => {
    const name = tidyName(nameBox.value)
    if (!name) {
      note.textContent = t('Add your name first, so friends know who you are.')
      return nameBox.focus()
    }
    friends = []
    trouble = ''
    await saved.set({ code, name, secret: hex(16), id: hex(6), sharing: true, until })
    // Starting it says how long it lasts, even before this phone knows where it is.
    if (until !== undefined && online) await send('POST', { start: true, until })
    draw()
    await update()
  }
  byId('friends-start').addEventListener('click', () => {
    const last = (document.querySelector('input[name="friends-last"]:checked') as HTMLInputElement | null)?.value ?? '7'
    void enter(newCode(random), last === 'none' ? null : Date.now() + Number(last) * DAY)
  })
  byId('friends-join').addEventListener('click', () => {
    const code = readCode(codeBox.value)
    if (!code) return void (note.textContent = t('That code isn’t right. It has eight letters and numbers.'))
    void enter(code)
  })
  sharing.addEventListener('change', async () => {
    const me = saved.get()
    if (!me) return
    await saved.set({ ...me, sharing: sharing.checked })
    // Hiding takes them off everyone's map at once, rather than leaving them where they were.
    if (!sharing.checked && online) await send('DELETE', { secret: me.secret })
    await update()
  })
  byId('friends-invite').addEventListener('click', async () => {
    const me = saved.get()
    if (!me) return
    const link = sharedLink(location.pathname + friendsHash(me.code))
    const shared = await platform.share.url(t('Join my group on Ma Piste'), link)
    if (shared.ok) return
    note.textContent = (await platform.share.copy(link)).ok ? t('Link copied. Paste it into a message.') : t('Send them the code {code}.', { code: showCode(me.code) })
  })
  byId('friends-leave').addEventListener('click', async () => {
    const me = saved.get()
    if (!me) return
    if (online) await send('DELETE', { secret: me.secret })
    friends = []
    trouble = ''
    await saved.set(null)
    draw()
  })

  const open = () => {
    ;(byId('about') as HTMLDialogElement).close()
    nameBox.value ||= saved.get()?.name ?? ''
    draw()
    dialog.showModal()
    void update()
  }
  byId('open-friends').addEventListener('click', open)
  draw()

  return {
    /** Everyone else in the group, for the search sheet: their name, and when and how far. */
    members() {
      const now = Date.now() + skew
      const fix = real()
      return saved.get() === null
        ? []
        : friends.map((friend) => ({
            id: friend.id,
            name: friend.name,
            detail: `${phrase(ago(now - friend.time))}${!insideBox(friend.at, pack.bbox) ? ' · ' + t('not at the resort') : fix ? ' · ' + metres(distance(fix, friend.at)) : ''}`,
          }))
    },
    /** Shows one of them on the map. */
    goTo(id: string) {
      const friend = friends.find((each) => each.id === id)
      if (friend) go(friend)
    },
    /** Opens the panel from a link with a group code in it, ready to join. */
    openLink(text: string) {
      const code = readCode(text)
      if (!code) return say(t('That group link isn’t right.'))
      if (saved.get()?.code !== code) codeBox.value = showCode(code)
      open()
      if (saved.get() && saved.get()!.code !== code) note.textContent = t('To join {code}, leave this group first.', { code: showCode(code) })
    },
  }
}
