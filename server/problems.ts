import { answered, KEEP_PROBLEM, MOST_ASKED, readAnswer, readProblem, stepsSoFar, type Answer, type Problem } from '../core/problem.ts'

/** A report as kept: with when it came, by the relay's clock. */
export type Kept = Problem & { time: number; answer?: Answer }

/** Where reports are kept, apart from anything of the friends'. */
export interface Problems {
  all(): Promise<Kept[]>
  put(problem: Kept): Promise<void>
  remove(id: string): Promise<void>
  wakeAt(time: number): Promise<void>
}

/** Bigger than any real report. Characters. */
const LONGEST = 1_000_000
/** More than this in an hour, or kept at once, isn't people reporting problems. */
const MOST_AN_HOUR = 40
const MOST = 500
const HOUR = 60 * 60 * 1000

const reply = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } })

/** Compared whole, however early they differ, so the time it takes gives nothing away. */
function same(a: string, b: string): boolean {
  let differs = a.length ^ b.length
  for (let i = 0; i < a.length; i++) differs |= a.charCodeAt(i) ^ b.charCodeAt(i % (b.length || 1))
  return differs === 0
}

const read = async (request: Request): Promise<unknown> => {
  const text = await request.text()
  try {
    return text.length <= LONGEST ? JSON.parse(text) : null
  } catch {
    return null
  }
}

/**
 * How far some reports have got, for the phone that sent them: it alone knows their ids, which can't be guessed.
 * Only the state and the reply, never what was reported. Asked for in the body, so ids stay out of addresses.
 */
export async function answerStatus(request: Request, store: Problems): Promise<Response> {
  if (request.method !== 'POST') return reply(405, { error: 'method' })
  const body = await read(request)
  const ids = typeof body === 'object' && body !== null ? (body as { ids?: unknown }).ids : undefined
  if (!Array.isArray(ids) || ids.length > MOST_ASKED) return reply(400, { error: 'bad ids' })
  const answers: Record<string, Answer> = {}
  for (const { id, time, answer } of await store.all()) if (ids.includes(id)) answers[id] = { ...(answer ?? { state: 'received', at: time }), steps: stepsSoFar(answer, time) }
  return reply(200, { answers })
}

/**
 * Anyone may send a report (POST). Only whoever has the key may read them (GET, or GET and DELETE with an id)
 * or answer one (PUT with an id); with no key set, nobody can. Nothing sent is ever shown to another user.
 */
export async function answerProblems(request: Request, store: Problems, now: number, key: string | undefined, id: string | null): Promise<Response> {
  if (request.method === 'POST' && id === null) {
    const problem = readProblem(await read(request))
    if (!problem) return reply(400, { error: 'bad report' })
    const kept = await store.all()
    // Sent again because the answer never arrived.
    if (kept.some((each) => each.id === problem.id)) return reply(200, { ok: true })
    if (kept.length >= MOST || kept.filter(({ time }) => now - time < HOUR).length >= MOST_AN_HOUR) return reply(429, { error: 'busy' })
    await store.put({ ...problem, time: now })
    await store.wakeAt(now + KEEP_PROBLEM)
    return reply(200, { ok: true })
  }
  const given = /^Bearer (.+)$/.exec(request.headers.get('authorization') ?? '')?.[1]
  if (!key || !given || !same(given, key)) return reply(404, { error: 'not found' })
  const kept = (await store.all()).sort((a, b) => a.time - b.time)
  if (id === null) return request.method === 'GET' ? reply(200, { problems: kept.map(({ picture, ...rest }) => ({ ...rest, picture: picture !== undefined })) }) : reply(405, { error: 'method' })
  const found = kept.find((each) => each.id === id)
  if (!found) return reply(404, { error: 'not found' })
  if (request.method === 'DELETE') {
    await store.remove(id)
    return reply(200, { ok: true })
  }
  if (request.method === 'PUT') {
    const given = readAnswer(await read(request), now)
    const answer = given && answered(found.answer, found.time, given)
    if (!answer) return reply(400, { error: 'bad answer' })
    await store.put({ ...found, answer })
    return reply(200, { answer })
  }
  return request.method === 'GET' ? reply(200, found) : reply(405, { error: 'method' })
}
