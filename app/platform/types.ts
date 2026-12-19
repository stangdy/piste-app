import type { Fix } from '../../core/types'

export type Failure = 'unsupported' | 'denied' | 'failed'
export type Result<T = void> = { ok: true; value: T } | { ok: false; reason: Failure }
export type Stop = () => void

export interface PickedFile {
  name: string
  data: Blob
}

/**
 * Everything the app may ask of the device. Each platform supplies one
 * implementation; a feature it lacks reports 'unsupported' and never throws.
 */
export interface Platform {
  connectivity: {
    /** Calls back with the current state at once, then on every change. */
    watch(onChange: (online: boolean) => void): Stop
  }
  location: {
    watch(onFix: (fix: Fix) => void, onError: (reason: Failure) => void): Stop
  }
  compass: {
    /** Call from a tap: iOS only asks for permission in response to one. */
    requestPermission(): Promise<Result>
    watch(onHeading: (degrees: number) => void, onError: (reason: Failure) => void): Stop
  }
  files: {
    pick(accept: string): Promise<Result<PickedFile>>
    save(file: PickedFile): Promise<Result>
  }
  share: {
    url(title: string, url: string): Promise<Result>
  }
  storage: {
    get(key: string): Promise<Result<Blob | null>>
    set(key: string, value: Blob): Promise<Result>
    remove(key: string): Promise<Result>
  }
  keepAwake: {
    /** Keeps the screen on until the returned function is called. */
    start(): Promise<Result<Stop>>
  }
}
