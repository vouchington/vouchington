import { AsyncLocalStorage } from 'node:async_hooks'
import type { PoolClient } from 'pg'
import { vi } from 'vitest'
import { readPool, writePool } from '@data-stores/psql'

type Connect = (
  callback?: (err: Error | undefined, client: PoolClient | undefined, done: unknown) => void,
) => Promise<PoolClient> | undefined

export type TrackedCheckouts = {
  /** Connections this operation has checked out and not yet released. */
  held: () => number
  /** Every checkout this operation has made, so a zero `held()` cannot pass vacuously. */
  total: () => number
  /** The most connections this operation has held at once. */
  peak: () => number
}

/**
 * Track the pool connections one operation checks out, following its async context, so
 * queries made by anything else in the process are not counted.
 */
export async function withTrackedPostgresCheckouts<T>(
  operation: (checkouts: TrackedCheckouts) => Promise<T>,
): Promise<T> {
  const owner = new AsyncLocalStorage<true>()
  const held = new Set<PoolClient>()
  let total = 0
  let peak = 0
  const track = (client: PoolClient) => {
    total++
    held.add(client)
    peak = Math.max(peak, held.size)
  }
  const restores = [readPool, writePool].map(pool => {
    const original = pool.connect as Connect
    const connect: Connect = callback => Reflect.apply(original, pool, [callback])
    const spy = vi.spyOn(pool, 'connect').mockImplementation(((
      callback?: Parameters<Connect>[0],
    ) => {
      if (!owner.getStore()) return connect(callback)
      if (callback)
        return connect((err, client, done) => {
          if (client) track(client)
          callback(err, client, done)
        })
      return connect()!.then(client => {
        track(client)
        return client
      })
    }) as never)
    const release = (_err: Error, client: PoolClient) => {
      held.delete(client)
    }
    pool.on('release', release)
    return () => {
      pool.off('release', release)
      spy.mockRestore()
    }
  })
  try {
    return await owner.run(true, () =>
      operation({ held: () => held.size, total: () => total, peak: () => peak }),
    )
  } finally {
    for (const restore of restores) restore()
  }
}
