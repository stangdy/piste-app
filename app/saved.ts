import type { Platform } from './platform/types.ts'

export interface Saved<T> {
  get(): T
  /** Changes it, and says whether it could be kept on this device. */
  set(value: T): Promise<boolean>
}

/** Something small kept on this device. Until it has been read, or if it can't be, it is `fallback`. */
export async function load<T>({ storage }: Platform, key: string, fallback: T, valid: (value: unknown) => value is T): Promise<Saved<T>> {
  let value = fallback
  const found = await storage.get(key)
  try {
    const read: unknown = found.ok && found.value ? JSON.parse(await found.value.text()) : fallback
    if (valid(read)) value = read
  } catch {
    // Damaged, so start afresh.
  }
  return {
    get: () => value,
    async set(next) {
      value = next
      return (await storage.set(key, new Blob([JSON.stringify(next)], { type: 'application/json' }))).ok
    },
  }
}
