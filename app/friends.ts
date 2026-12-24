import { clockIn } from '../core/clock.ts'
import { locale, phrase, t } from './i18n.ts'
import { ago, friendsHash, newCode, readCode, showCode, type Friend } from '../core/friends.ts'
import { distance, insideBox } from '../core/geo.ts'
import { tidyName } from '../core/pin-link.ts'
import type { ResortPack } from '../core/resort.ts'
import type { Fix, LatLon } from '../core/types.ts'
import { byId, freeSpace, sharedLink } from './dom.ts'
import type { Pins } from './pins.ts'
import type { Platform } from './platform/types.ts'
import { load } from './saved.ts'
import type { Switcher } from './views/switcher.ts'
import { metres } from './words.ts'

/** How often to send and fetch while the app is open. Milliseconds. */
const EVERY = 30_000
/** The same while watching a friend live, or being watched. */
const LIVE = 2000
/** Watching stops by itself after this long, to spare both batteries. Milliseconds. */
const LIVE_FOR = 10 * 60_000
/** The map has reached a friend this long after they were tapped. Milliseconds. */
const ARRIVED = 1500
/** A place no older than this is live. Milliseconds. */
const FRESH = 10_000
/** Between places sent further apart than this, a friend isn't slid along: nobody knows the way they went. Milliseconds. */
const TOO_LONG = 60_000
/** Out of sight, where the phone allows it, send after moving this far, and no more often than EVERY (or LIVE). Metres. */
const MOVED = 50
const MOVED_LIVE = 5
/** Older than this, a friend is drawn faded. Milliseconds. */
const OLD = 10 * 60_000

interface Membership {
  code: string
  name: string
  /** Only this phone knows it, so only this phone can move or remove its place. */
  secret: string
  id: string
  sharing: boolean
  /** Whether friends may watch them live. They may, unless this is false. */
  live?: boolean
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
  pins: Pick<Pins, 'showFriend' | 'moveFriend' | 'friend'>
  say: (text: string, symbol?: string) => void
}

/**
 * Friends: a group shares where each of them is, through a small relay that keeps
 * no accounts and wipes everything after a day. While the app is open, and, where the
 * phone allows it, with the app out of sight too.
 */
export async function setUpFriends({ platform, pack, views, real, pins, say }: Surroundings) {
  const saved = await load<Membership | null>(platform, 'friends', null, isMembership)
  const dialog = byId('friends') as HTMLDialogElement
  const nameBox = byId('friends-name') as HTMLInputElement
  const codeBox = byId('friends-code') as HTMLInputElement
  const sharing = byId('friends-sharing') as HTMLInputElement
  const maybeLive = byId('friends-live') as HTMLInputElement
  const note = byId('friends-note')
  if (platform.location.watchAlways) {
    byId('friends-intro').textContent = t('See each other on the map. While you share, where you are is sent even with your phone locked, and wiped after a day. No account needed.')
  }
  let online = false
  let friends: Friend[] = []
  /** The relay's clock less this phone's. */
  let skew = 0
  let trouble = ''
  /** The friend being watched live, since when, and how often the map had been moved by hand then. */
  let watching: { id: string; since: number; hand: number } | null = null
  /** Who is watching them live. */
  let watchedBy: string[] = []
  /** How long each friend's last move took them, by the relay's clock. */
  let glides = new Map<string, number>()
  const mayWatch = () => saved.get()?.live !== false
  const live = () => watching !== null || (watchedBy.length > 0 && mayWatch())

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
      const answer = (await response.json()) as { now: number; until?: number | null; friends: Friend[]; watchers?: string[] }
      skew = answer.now - Date.now()
      if (answer.until !== undefined && saved.get() === me && me.until !== answer.until) await saved.set({ ...me, until: answer.until })
      const before = new Map(friends.map(({ id, time }) => [id, time]))
      friends = answer.friends.filter(({ id }) => id !== me.id)
      glides = new Map(
        friends.map(({ id, time }) => {
          const took = time - (before.get(id) ?? 0)
          return [id, took > 0 ? (took > TOO_LONG ? 0 : Math.min(took, LIVE * 1.5)) : (glides.get(id) ?? 0)]
        }),
      )
      if (answer.watchers) heard(answer.watchers)
      trouble = ''
    } catch {
      trouble = t('Couldn’t reach your friends just now.')
    }
  }

  /** Says so when someone starts watching them. */
  const heard = (names: string[]) => {
    const fresh = names.filter((name) => !watchedBy.includes(name))
    watchedBy = names
    if (fresh.length > 0 && mayWatch() && document.visibilityState === 'visible') say(t('{name} is following you live', { name: fresh.join(', ') }), 'dot.radiowaves.left.and.right')
  }
  /** What is sent each time: where they are, and whom they are watching. */
  const report = (me: Membership, at: LatLon) => ({ secret: me.secret, id: me.id, name: me.name, at: { lat: at.lat, lon: at.lon }, ...(watching && { watch: watching.id }) })
  const wordFor = (friend: Friend) => {
    const old = Date.now() + skew - friend.time
    return old < FRESH ? t('Live') : phrase(ago(old))
  }

  /** Out of sight, where the phone allows it, keeps sending where they are. */
  let stopAlways: (() => void) | null = null
  /** How far they move between readings, as asked for. */
  let every = 0
  let sentAt = 0
  const keepSharing = () => {
    const wanted = saved.get()?.sharing && platform.location.watchAlways ? (watchedBy.length > 0 && mayWatch() ? MOVED_LIVE : MOVED) : 0
    if (wanted === every) return
    every = wanted
    // The next begins before the last ends, so the phone never thinks it is done with and puts the app to sleep.
    const last = stopAlways
    stopAlways = wanted
      ? platform.location.watchAlways!(
          wanted,
          async (fix) => {
            // In sight, the timer below does this.
            const now = Date.now()
            const me = saved.get()
            if (document.visibilityState === 'visible' || !me?.sharing || now - sentAt < (wanted === MOVED_LIVE ? LIVE : EVERY)) return
            sentAt = now
            await send('POST', report(me, fix))
            keepSharing()
          },
          () => {},
        )
      : null
    last?.()
  }

  const draw = () => {
    keepSharing()
    const me = saved.get()
    const now = Date.now() + skew
    views.showFriends(me ? friends.filter(({ at }) => insideBox(at, pack.bbox)).map(({ id, name, at, time }) => ({ id, name, at, old: now - time > OLD, glide: glides.get(id) ?? 0 })) : [])
    const shown = friends.find(({ id }) => id === pins.friend())
    if (shown) pins.moveFriend(shown.id, shown.at, wordFor(shown))
    byId('friends-out').hidden = me !== null
    byId('friends-in').hidden = me === null
    if (!me) return void (note.textContent = trouble)
    byId('friends-ends').textContent =
      me.until === null ? t('No end date. Leave the group when you’re done.') : me.until === undefined ? '' : t('Ends {when}. Everything in it is then wiped.', { when: when(me.until - skew, pack.timeZone) })
    byId('friends-group').textContent = showCode(me.code)
    sharing.checked = me.sharing
    byId('friends-watched').hidden = watchedBy.length === 0 || !mayWatch()
    byId('friends-watched').textContent = t('{name} is following you live', { name: watchedBy.join(', ') })
    maybeLive.checked = mayWatch()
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
        detail.textContent = `${wordFor(friend)}${insideBox(friend.at, pack.bbox) ? far : ' · ' + t('not at the resort')}`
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
    // Watching ends once something else is shown, or after a while.
    if (watching && pins.friend() !== watching.id) watching = null
    if (watching && Date.now() - watching.since > LIVE_FOR) {
      watching = null
      say(t('Live following has stopped, to save battery. Tap them again to carry on.'))
    }
    if (!me || !online || busy || document.visibilityState !== 'visible') return draw()
    busy = true
    const fix = real()
    await (me.sharing && fix ? send('POST', report(me, fix)) : send('GET'))
    busy = false
    draw()
    const friend = watching && friends.find(({ id }) => id === watching!.id)
    // Not while the map is still on its way there.
    if (watching && friend && Date.now() - watching.since > ARRIVED && insideBox(friend.at, pack.bbox)) views.chase(friend.at, freeSpace(), watching.hand)
  }
  /** Again in a while: sooner while someone is watching. */
  let next: ReturnType<typeof setTimeout> | undefined
  const again = () => {
    clearTimeout(next)
    next = setTimeout(() => void update().finally(again), live() ? LIVE : EVERY)
  }
  again()
  document.addEventListener('visibilitychange', () => void update())
  platform.connectivity.watch((now) => {
    online = now
    void update()
  })

  const go = (friend: Friend) => {
    if (!insideBox(friend.at, pack.bbox)) return say(t('{name} isn’t at the resort.', { name: friend.name }))
    dialog.close()
    pins.showFriend(friend.id, friend.name, friend.at, wordFor(friend))
    watching = { id: friend.id, since: Date.now(), hand: views.hand() }
    // Asked for by sending where they are themselves: to follow someone live, you share too.
    if (!saved.get()?.sharing) say(t('Share where you are to follow friends live.'))
    void update().finally(again)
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
  maybeLive.addEventListener('change', async () => {
    const me = saved.get()
    if (!me) return
    await saved.set({ ...me, live: maybeLive.checked })
    draw()
    again()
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
    watching = null
    watchedBy = []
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
