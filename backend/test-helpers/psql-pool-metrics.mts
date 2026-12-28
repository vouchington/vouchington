import { registerPsqlPoolMetrics } from '@vouchington/postgres/testing'
import { registerBunPoolSockets, readBunPoolSocketHandles } from './bun-pool-sockets.mts'

export async function registerCurrentPsqlPoolMetrics(): Promise<void> {
  const { writePool, readPool, advisoryLockPool, jobSerializationPool } =
    await import('../data-stores/psql/runtime.mts')
  const pools = {
    write: writePool,
    read: readPool,
    advisoryLock: advisoryLockPool,
    jobSerialization: jobSerializationPool,
  }
  registerPsqlPoolMetrics(pools)
  if (process.versions.bun && process.platform === 'linux') {
    registerBunPoolSockets(Object.values(pools))
    // Replace the package's empty async-hooks provider on Bun only.
    Reflect.set(
      globalThis,
      Symbol.for('vitest-fork-leak-pool-socket-handles'),
      readBunPoolSocketHandles,
    )
  }
}
