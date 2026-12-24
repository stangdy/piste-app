import { DurableObject } from 'cloudflare:workers'
import { current, KEEP, readCode, type Member } from '../core/friends.ts'
import { KEEP_PROBLEM } from '../core/problem.ts'
import { answerProblems, answerStatus, type Kept, type Problems } from './problems.ts'
import { answer, forApp, preflight, type Store } from './relay.ts'

interface Env {
  ASSETS: { fetch(request: Request): Promise<Response> }
  GROUPS: DurableObjectNamespace<Group>
  REPORTS: DurableObjectNamespace<Reports>
  /** Reads the reports. Set in Cloudflare's own settings, never in git; without it nobody can read them. */
  REPORTS_KEY?: string
}

/** The relay for one group of friends, and nothing else: no accounts, and positions wiped after a day. */
export class Group extends DurableObject<Env> {
  private store: Store = {
    read: async () => {
      if (await this.ctx.storage.get<boolean>('ended')) return 'ended'
      const until = await this.ctx.storage.get<number | null>('until')
      return until === undefined ? null : { members: (await this.ctx.storage.get<Member[]>('members')) ?? [], until }
    },
    write: async ({ members, until }) => {
      await this.ctx.storage.put('members', members)
      // Live positions come every couple of seconds, so nothing is written that hasn't changed.
      if ((await this.ctx.storage.get<number | null>('until')) !== until) await this.ctx.storage.put('until', until)
    },
    end: async () => {
      await this.ctx.storage.deleteAll()
      await this.ctx.storage.put('ended', true)
    },
    // Woken early, it finds nothing too old and asks again.
    wakeAt: async (time) => {
      const set = await this.ctx.storage.getAlarm()
      if (set === null || set > time) await this.ctx.storage.setAlarm(time)
    },
  }

  override fetch(request: Request): Promise<Response> {
    return answer(request, this.store, Date.now())
  }

  /** Wipes positions a day old, and the whole group once its time is up. */
  override async alarm(): Promise<void> {
    const now = Date.now()
    const group = await this.store.read()
    if (group === null || group === 'ended') return
    if (group.until !== null && now >= group.until) return this.store.end()
    const members = current(group.members, now)
    await this.store.write({ members, until: group.until })
    const next = Math.min(...members.map(({ time }) => time + KEEP), group.until ?? Infinity)
    if (Number.isFinite(next)) await this.store.wakeAt(next)
  }
}

/** Problems people report: kept apart from the friends' groups, and wiped after 90 days. */
export class Reports extends DurableObject<Env> {
  private store: Problems = {
    all: async () => [...(await this.ctx.storage.list<Kept>({ prefix: 'r:' })).values()],
    put: (problem) => this.ctx.storage.put(`r:${problem.id}`, problem),
    remove: async (id) => void (await this.ctx.storage.delete(`r:${id}`)),
    wakeAt: async (time) => {
      if ((await this.ctx.storage.getAlarm()) === null) await this.ctx.storage.setAlarm(time)
    },
  }

  override fetch(request: Request): Promise<Response> {
    const { pathname } = new URL(request.url)
    if (pathname.endsWith('/status')) return answerStatus(request, this.store)
    const id = /\/api\/reports\/([0-9a-f]{16})$/.exec(pathname)?.[1] ?? null
    return answerProblems(request, this.store, Date.now(), this.env.REPORTS_KEY, id)
  }

  override async alarm(): Promise<void> {
    const kept = await this.store.all()
    const old = kept.filter(({ time }) => Date.now() - time >= KEEP_PROBLEM)
    for (const { id } of old) await this.store.remove(id)
    const next = Math.min(...kept.filter((each) => !old.includes(each)).map(({ time }) => time + KEEP_PROBLEM))
    if (Number.isFinite(next)) await this.ctx.storage.setAlarm(next)
  }
}

export default {
  /** Only addresses under /api/ come here; Cloudflare serves the app's own files itself. */
  async fetch(request: Request, env: Env): Promise<Response> {
    const { pathname } = new URL(request.url)
    if (/\/api\/reports(\/([0-9a-f]{16}|status))?$/.test(pathname)) {
      return preflight(request) ?? forApp(request, await env.REPORTS.get(env.REPORTS.idFromName('all')).fetch(request))
    }
    const asked = /\/api\/friends\/([^/]+)$/.exec(pathname)?.[1]
    if (asked === undefined) return env.ASSETS.fetch(request)
    const checked = preflight(request)
    if (checked) return checked
    const code = readCode(asked)
    if (code !== asked) return forApp(request, new Response('Not found', { status: 404 }))
    return forApp(request, await env.GROUPS.get(env.GROUPS.idFromName(code)).fetch(request))
  },
}
