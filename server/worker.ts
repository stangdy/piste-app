import { DurableObject } from 'cloudflare:workers'
import { current, KEEP, readCode, type Member } from '../core/friends.ts'
import { answer } from './relay.ts'

interface Env {
  ASSETS: { fetch(request: Request): Promise<Response> }
  GROUPS: DurableObjectNamespace<Group>
}

/** The relay for one group of friends, and nothing else: no accounts, and positions wiped after a day. */
export class Group extends DurableObject<Env> {
  private store = {
    read: async () => (await this.ctx.storage.get<Member[]>('members')) ?? [],
    write: (members: Member[]) => this.ctx.storage.put('members', members),
    wakeAt: (time: number) => this.ctx.storage.setAlarm(time),
  }

  override fetch(request: Request): Promise<Response> {
    return answer(request, this.store, Date.now())
  }

  override async alarm(): Promise<void> {
    const now = Date.now()
    const left = current(await this.store.read(), now)
    if (left.length === 0) return this.ctx.storage.deleteAll()
    await this.store.write(left)
    await this.store.wakeAt(Math.min(...left.map(({ time }) => time)) + KEEP)
  }
}

export default {
  /** Only addresses under /api/ come here; Cloudflare serves the app's own files itself. */
  async fetch(request: Request, env: Env): Promise<Response> {
    const asked = /\/api\/friends\/([^/]+)$/.exec(new URL(request.url).pathname)?.[1]
    if (asked === undefined) return env.ASSETS.fetch(request)
    const code = readCode(asked)
    if (code !== asked) return new Response('Not found', { status: 404 })
    return env.GROUPS.get(env.GROUPS.idFromName(code)).fetch(request)
  },
}
