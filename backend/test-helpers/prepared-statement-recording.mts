import { Pool, readPool, writePool } from '@data-stores/psql'
import { onTestFinished, vi } from 'vitest'

type PoolName = 'read' | 'write'
type PreparedStatement = { pool: PoolName; annotation: string; name: string }
type QueryClient = { query: (...args: unknown[]) => unknown }

/** Records each prepared statement sent to the database, with the pool its connection is from. */
export function recordPreparedStatements() {
  const owners = new WeakMap<object, PoolName>()
  const recorded: PreparedStatement[] = []
  for (const [name, pool] of [
    ['read', readPool],
    ['write', writePool],
  ] as const) {
    const own = (client: object) => owners.set(client, name)
    pool.on('acquire', own)
    onTestFinished(() => {
      pool.off('acquire', own)
    })
  }
  const { prototype } = (readPool as unknown as { Client: { prototype: QueryClient } }).Client
  const query = prototype.query
  const spy = vi.spyOn(prototype, 'query').mockImplementation(function (this: object, ...args) {
    const config = args[0] as { name?: string; text?: string }
    const pool = owners.get(this)
    const annotation = /^\s*\/\*\s*(\S+)/.exec(config.text ?? '')?.[1]
    if (pool && annotation && config.name) recorded.push({ pool, annotation, name: config.name })
    return query.apply(this, args)
  })
  onTestFinished(() => {
    spy.mockRestore()
  })
  return { take: () => recorded.splice(0) }
}

/** One connection from each of the application's pools, for a warm-up under test. */
export function oneConnectionPerPool() {
  return {
    read: { pool: readPool, connections: 1 },
    write: { pool: writePool, connections: 1 },
  }
}

/** A pool whose database refuses every connection, ended when the test finishes. */
export function createUnreachablePool() {
  const pool = new Pool({ connectionString: 'postgresql://127.0.0.1:1/unreachable' })
  pool.on('error', () => {})
  onTestFinished(() => pool.end())
  return pool
}
