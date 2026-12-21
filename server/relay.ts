import { KEEP, readReport, take, visible, type Member } from '../core/friends.ts'

/** Where one group's positions are kept. */
export interface Store {
  read(): Promise<Member[]>
  write(members: Member[]): Promise<void>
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
 * DELETE with your secret takes you out. Nothing is kept for more than a day.
 */
export async function answer(request: Request, store: Store, now: number): Promise<Response> {
  const members = await store.read()
  if (request.method === 'GET') return reply(200, { now, friends: visible(members, now) })
  if (request.method === 'POST') {
    const report = readReport(await readBody(request))
    if (!report) return reply(400, { error: 'bad report' })
    const next = take(members, report, now)
    if (!next) return reply(409, { error: 'full' })
    await store.write(next)
    await store.wakeAt(now + KEEP)
    return reply(200, { now, friends: visible(next, now) })
  }
  if (request.method === 'DELETE') {
    const body = await readBody(request)
    const secret = typeof body === 'object' && body !== null ? (body as { secret?: unknown }).secret : null
    await store.write(members.filter((member) => member.secret !== secret))
    return reply(200, { now, friends: visible(members.filter((member) => member.secret !== secret), now) })
  }
  return reply(405, { error: 'method' })
}
