import { ValkeyCache } from 'valkyries/cache'
import { vi } from 'vitest'

type Fill = (this: unknown, ...args: unknown[]) => Promise<void>
type CacheFills = {
  setBatchIfNotInvalidated: Fill
  setBySerializedKeyIfNotInvalidated: Fill
}

/**
 * Runs a read, then waits for every cache write it started. A read that misses returns before its
 * write lands, so without this an immediate second read can miss too.
 */
export async function settleCacheFills<T>(read: () => PromiseLike<T>): Promise<T> {
  const target = ValkeyCache.prototype as unknown as CacheFills
  const pending: Promise<void>[] = []
  const spies = (['setBatchIfNotInvalidated', 'setBySerializedKeyIfNotInvalidated'] as const).map(
    method => {
      const fill = target[method]
      return vi.spyOn(target, method).mockImplementation(function (this: unknown, ...args) {
        const write = fill.apply(this, args)
        pending.push(write)
        return write
      })
    },
  )
  try {
    const result = await read()
    await Promise.all(pending)
    return result
  } finally {
    for (const spy of spies) spy.mockRestore()
  }
}
