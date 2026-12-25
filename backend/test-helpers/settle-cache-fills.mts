import { ValkeyCache } from 'valkyries/cache'

type Fill = (this: unknown, ...args: unknown[]) => Promise<void>
const methods = ['setBatchIfNotInvalidated', 'setBySerializedKeyIfNotInvalidated'] as const

/** The writes started during each call still in progress. Overlapping calls share the wrappers. */
const waiting = new Set<Promise<void>[]>()
let unwrap: (() => void) | undefined

function wrapFills() {
  const target = ValkeyCache.prototype as unknown as Record<(typeof methods)[number], Fill>
  const originals = methods.map(method => [method, target[method]] as const)
  for (const [method, fill] of originals) {
    target[method] = function (...args) {
      const write = fill.apply(this, args)
      for (const writes of waiting) writes.push(write)
      return write
    }
  }
  return () => {
    for (const [method, fill] of originals) target[method] = fill
  }
}

/**
 * Runs a read, then waits for every cache write started meanwhile. A read that misses returns
 * before its write lands, so without this an immediate second read can miss too.
 */
export async function settleCacheFills<T>(read: () => PromiseLike<T>): Promise<T> {
  const writes: Promise<void>[] = []
  waiting.add(writes)
  unwrap ??= wrapFills()
  try {
    const result = await read()
    await Promise.all(writes)
    return result
  } finally {
    waiting.delete(writes)
    if (waiting.size === 0) {
      unwrap?.()
      unwrap = undefined
    }
  }
}
