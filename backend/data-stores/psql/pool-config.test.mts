import { describe, expect, it } from 'vitest'
import { getPsqlPoolConfiguration, getPsqlPoolEnvironment } from './pool-config.mts'

function poolSizes(env: NodeJS.ProcessEnv) {
  const { readMin, readMax, writeMin, writeMax, advisoryLockMax } = getPsqlPoolConfiguration(
    getPsqlPoolEnvironment(env),
  )
  return { readMin, readMax, writeMin, writeMax, advisoryLockMax }
}

describe('PostgreSQL pool sizes per environment', () => {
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

  it.each(['production', 'development'])('leaves %s on the package defaults', environment => {
    expect(poolSizes({ ENVIRONMENT: environment, WORKER_QUEUE_CLASS: 'all' })).toEqual({
      readMin: 0,
      readMax: 20,
      writeMin: 0,
      writeMax: 20,
      advisoryLockMax: 4,
    })
  })

  it('passes the live environment through outside staging', () => {
    const env = { ENVIRONMENT: 'production' }

    expect(getPsqlPoolEnvironment(env)).toBe(env)
  })
})
