import { afterEach, describe, expect, it, onTestFinished, vi } from 'vitest'
import { getPsqlPoolConfiguration, getPsqlPoolEnvironment } from './pool-config.mts'

function poolSizes(env: NodeJS.ProcessEnv) {
  const { readMin, readMax, writeMin, writeMax, advisoryLockMax } = getPsqlPoolConfiguration(
    getPsqlPoolEnvironment(env),
  )
  return { readMin, readMax, writeMin, writeMax, advisoryLockMax }
}

describe('PostgreSQL pool sizes per environment', () => {
  afterEach(() => {
    vi.unstubAllEnvs()
    vi.resetModules()
  })

  it('keeps staging worker pools small, whatever the task definition sets', () => {
    expect(
      poolSizes({ ENVIRONMENT: 'staging', WORKER_QUEUE_CLASS: 'all', PG_POOL_MAX: '8' }),
    ).toEqual({ readMin: 1, readMax: 4, writeMin: 2, writeMax: 4, advisoryLockMax: 4 })
  })

  it('keeps staging API pools small, whatever the task definition sets', () => {
    expect(poolSizes({ ENVIRONMENT: 'staging', PG_READ_POOL_MAX: '20' })).toEqual({
      readMin: 2,
      readMax: 4,
      writeMin: 1,
      writeMax: 3,
      advisoryLockMax: 3,
    })
  })

  it.each(['production', 'development'])('passes the environment through in %s', environment => {
    const env = { ENVIRONMENT: environment, WORKER_QUEUE_CLASS: 'all' }

    expect(getPsqlPoolEnvironment(env)).toBe(env)
  })

  it('gives the runtime pools the staging sizes', async () => {
    vi.stubEnv('ENVIRONMENT', 'staging')
    // With `test`, the package uses its own test pool sizes.
    vi.stubEnv('NODE_ENV', 'staging')
    vi.stubEnv('WORKER_QUEUE_CLASS', 'all')
    vi.stubEnv('PG_POOL_MAX', '8')
    vi.resetModules()
    const { psql, readPool, writePool, jobSerializationPool } = await import('./runtime.mts')
    onTestFinished(async () => {
      await Promise.all([psql.close(), jobSerializationPool.end()])
    })

    expect(readPool.options).toMatchObject({ min: 1, max: 4 })
    expect(writePool.options).toMatchObject({ min: 2, max: 4 })
  })
})
