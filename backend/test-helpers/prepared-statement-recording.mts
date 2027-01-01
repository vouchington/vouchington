import { Pool, readPool, writePool } from '@data-stores/psql'
import { onTestFinished, vi } from 'vitest'

type PoolName = 'read' | 'write'
type PreparedStatement = { pool: PoolName; client: number; annotation: string; name: string }
type QueryClient = { query: (...args: unknown[]) => unknown }

/** Records each prepared statement sent to the database, with its connection's pool and number. */
export function recordPreparedStatements() {
  const owners = new WeakMap<object, PoolName>()
  const recorded: PreparedStatement[] = []
  const numbers = new Map<object, number>()
  const numberOf = (client: object) =>
    numbers.get(client) ?? numbers.set(client, numbers.size).size - 1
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
    if (pool && annotation && config.name) {
      recorded.push({ pool, client: numberOf(this), annotation, name: config.name })
    }
    return query.apply(this, args)
  })
  onTestFinished(() => {
    spy.mockRestore()
  })
  return { take: () => recorded.splice(0) }
}

/** The application's pools, with that many connections of each, for a warm-up under test. */
export function connectionsPerPool({ read = 1, write = 1 } = {}) {
  // A checkout past a pool's maximum would wait for the warm-up's whole time budget.
  if (read > (readPool.options.max ?? 0) || write > (writePool.options.max ?? 0)) {
    throw new Error('The test database pools are too small for this many connections')
  }
  return {
    read: { pool: readPool, connections: read },
    write: { pool: writePool, connections: write },
  }
}

/** A pool whose database refuses every connection, ended when the test finishes. */
export function createUnreachablePool() {
  const pool = new Pool({ connectionString: 'postgresql://127.0.0.1:1/unreachable' })
  pool.on('error', () => {})
  onTestFinished(() => pool.end())
  return pool
}
