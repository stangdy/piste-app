import { KEEP_PROBLEM, readProblem, type Problem } from '../core/problem.ts'

/** A report as kept: with when it came, by the relay's clock. */
export type Kept = Problem & { time: number }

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

/**
 * Anyone may send a report (POST). Only whoever has the key may read them (GET, or GET and DELETE with an id);
 * with no key set, nobody can. Nothing sent is ever shown to another user.
 */
export async function answerProblems(request: Request, store: Problems, now: number, key: string | undefined, id: string | null): Promise<Response> {
  if (request.method === 'POST' && id === null) {
    const text = await request.text()
    let body: unknown = null
    try {
      if (text.length <= LONGEST) body = JSON.parse(text)
    } catch {
      // Not a report.
    }
    const problem = readProblem(body)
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
  return request.method === 'GET' ? reply(200, found) : reply(405, { error: 'method' })
}
