// The little of Cloudflare's runtime the relay uses, so as not to need its type package.
interface DurableObjectStorage {
  get<T>(key: string): Promise<T | undefined>
  put<T>(key: string, value: T): Promise<void>
  setAlarm(time: number): Promise<void>
  getAlarm(): Promise<number | null>
  delete(key: string): Promise<boolean>
  list<T>(options: { prefix: string }): Promise<Map<string, T>>
  deleteAll(): Promise<void>
}
interface DurableObjectState {
  storage: DurableObjectStorage
}
interface DurableObjectStub {
  fetch(request: Request): Promise<Response>
}
interface DurableObjectNamespace<_T = unknown> {
  idFromName(name: string): unknown
  get(id: unknown): DurableObjectStub
}
declare module 'cloudflare:workers' {
  export abstract class DurableObject<Env = unknown> {
    protected ctx: DurableObjectState
    protected env: Env
    constructor(ctx: DurableObjectState, env: Env)
    fetch?(request: Request): Promise<Response>
    alarm?(): Promise<void>
  }
}
