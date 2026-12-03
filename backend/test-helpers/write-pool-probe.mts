import { AsyncLocalStorage } from 'node:async_hooks'
import { write, writePool } from '@data-stores/psql'
import { runPoolObservationExclusively } from 'vouchington-tooling/postgres-test-faults'

/** Probe or fail a checkout requested by this operation, before the pool can hand out a client. */
export async function beforeWritePoolCheckout<T>(
  operation: () => Promise<T>,
  beforeCheckout: (number: number) => void | Promise<void>,
): Promise<T> {
  return runPoolObservationExclusively(async () => {
    const scope = new AsyncLocalStorage<boolean>()
    const connect = writePool.connect
    const descriptor = Object.getOwnPropertyDescriptor(writePool, 'connect')
    let checkouts = 0
    writePool.connect = ((...args: unknown[]) => {
      if (!scope.getStore()) return Reflect.apply(connect, writePool, args)

      const number = ++checkouts
      const ready = Promise.resolve().then(() => scope.exit(() => beforeCheckout(number)))
      const callback = args[0]
      if (typeof callback !== 'function') {
        return ready.then(() => Reflect.apply(connect, writePool, args))
      }
      void connectWithCallback(err => Reflect.apply(callback, undefined, [err]))

      async function connectWithCallback(onCheckoutError: (err: unknown) => void) {
        try {
          await ready
        } catch (err) {
          onCheckoutError(err)
          return
        }
        Reflect.apply(connect, writePool, args)
      }
    }) as typeof writePool.connect
    try {
      return await scope.run(true, operation)
    } finally {
      if (descriptor) Object.defineProperty(writePool, 'connect', descriptor)
      else Reflect.deleteProperty(writePool, 'connect')
    }
  })
}

export async function probeWritePool(value: number): Promise<number | undefined> {
  if (writePool.idleCount === 0 && writePool.totalCount >= (writePool.options.max ?? 1)) {
    throw new Error('The write pool has no connection available for the probe')
  }
  const result = await write<{ value: number }>(
    '/* testWritePoolProbe */ SELECT $1::int AS value',
    [value],
  )
  return result.rows[0]?.value
}

export async function withOnlyOneWritePoolClientAvailable<T>(
  callback: () => Promise<T>,
): Promise<T> {
  const clientsToHold = Math.max(0, (writePool.options.max ?? 1) - 1)
  const acquired = await Promise.allSettled(
    Array.from({ length: clientsToHold }, () => writePool.connect()),
  )
  const heldClients = acquired.flatMap(item => (item.status === 'fulfilled' ? [item.value] : []))
  const failures: unknown[] = acquired.flatMap(item =>
    item.status === 'rejected' ? [item.reason] : [],
  )
  let result: T | undefined
  try {
    if (!failures.length) result = await callback()
  } catch (err) {
    failures.push(err)
  } finally {
    for (const client of heldClients) {
      try {
        client.release()
      } catch (err) {
        failures.push(err)
      }
    }
  }
  if (failures.length === 1) throw failures[0]
  if (failures.length > 1) throw new AggregateError(failures, 'Write-pool probe and release failed')
  return result as T
}
