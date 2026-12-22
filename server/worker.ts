import { DurableObject } from 'cloudflare:workers'
import { current, KEEP, readCode, type Member } from '../core/friends.ts'
import { answer, forApp, preflight, type Store } from './relay.ts'

interface Env {
  ASSETS: { fetch(request: Request): Promise<Response> }
  GROUPS: DurableObjectNamespace<Group>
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
      await this.ctx.storage.put('until', until)
    },
    end: async () => {
      await this.ctx.storage.deleteAll()
      await this.ctx.storage.put('ended', true)
    },
    wakeAt: (time) => this.ctx.storage.setAlarm(time),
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

export default {
  /** Only addresses under /api/ come here; Cloudflare serves the app's own files itself. */
  async fetch(request: Request, env: Env): Promise<Response> {
    const asked = /\/api\/friends\/([^/]+)$/.exec(new URL(request.url).pathname)?.[1]
    if (asked === undefined) return env.ASSETS.fetch(request)
    const checked = preflight(request)
    if (checked) return checked
    const code = readCode(asked)
    if (code !== asked) return forApp(request, new Response('Not found', { status: 404 }))
    return forApp(request, await env.GROUPS.get(env.GROUPS.idFromName(code)).fetch(request))
  },
}
