import { KEEP, readReport, readUntil, take, visible, type Member } from '../core/friends.ts'

/** A group: who is in it, and when it ends (null for never). */
export interface Group {
  members: Member[]
  until: number | null
}

/** Where one group is kept. */
export interface Store {
  /** Null before anyone has joined; 'ended' once its time is up. */
  read(): Promise<Group | null | 'ended'>
  write(group: Group): Promise<void>
  /** Wipes everything, leaving only a mark that it has ended, so its code can't be taken up again. */
  end(): Promise<void>
  /** Asks to be woken at this time, to wipe what is too old. */
  wakeAt(time: number): Promise<void>
}

/** Nothing anyone sends need be longer than this. Characters. */
const LONGEST = 1000

const reply = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } })

const readBody = async (request: Request): Promise<unknown> => {
  const text = await request.text()
  if (text.length > LONGEST) return null
  try {
    return JSON.parse(text)
  } catch {
    return null
  }
}

/**
 * One group's relay. GET reads where everyone is; POST sends where you are and reads the rest;
 * DELETE with your secret takes you out. Positions are kept for a day; the group until it ends.
 */
export async function answer(request: Request, store: Store, now: number): Promise<Response> {
  const found = await store.read()
  if (found === 'ended' || (found && found.until !== null && now >= found.until)) {
    if (found !== 'ended') await store.end()
    return reply(410, { error: 'ended' })
  }
  const group = found ?? { members: [], until: null }
  // Until someone starts the group, how long it lasts isn't known.
  const say = (members: Member[]) => reply(200, { now, until: found || request.method === 'POST' ? group.until : undefined, friends: visible(members, now) })
  if (request.method === 'GET') return say(group.members)
  if (request.method === 'POST') {
    const body = await readBody(request)
    const report = readReport(body)
    const asked = typeof body === 'object' && body !== null ? (body as { start?: unknown; until?: unknown }) : {}
    // The first to send starts the group, and says how long it lasts; whoever starts it can do so before they have a position.
    if (!found) {
      const until = readUntil(asked.until, now)
      if (until === undefined || (!report && asked.start !== true)) return reply(400, { error: 'bad start' })
      group.until = until
      if (!report) {
        await store.write(group)
        if (until !== null) await store.wakeAt(until)
        return say([])
      }
    }
    if (!report) return reply(400, { error: 'bad report' })
    const members = take(group.members, report, now)
    if (!members) return reply(409, { error: 'full' })
    await store.write({ members, until: group.until })
    await store.wakeAt(Math.min(now + KEEP, group.until ?? Infinity))
    return say(members)
  }
  if (request.method === 'DELETE') {
    const body = await readBody(request)
    const secret = typeof body === 'object' && body !== null ? (body as { secret?: unknown }).secret : null
    const members = group.members.filter((member) => member.secret !== secret)
    if (found) await store.write({ members, until: group.until })
    return say(members)
  }
  return reply(405, { error: 'method' })
}
