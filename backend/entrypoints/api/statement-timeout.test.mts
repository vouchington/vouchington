import { afterEach, describe, expect, it, vi } from 'vitest'
import { getPsqlPoolConfiguration, getPsqlPoolEnvironment } from '@data-stores/psql/pool-config'
import { applyApiStatementTimeout } from './statement-timeout.mts'

function statementTimeout() {
  return getPsqlPoolConfiguration(getPsqlPoolEnvironment()).common.statement_timeout
}

describe('API statement timeout', () => {
  afterEach(() => {
    vi.unstubAllEnvs()
  })

  it.each(['staging', 'production'])(
    'stops API queries after 5 seconds in %s, whatever the task definition sets',
    environment => {
      // With `test`, the package turns the statement timeout off.
      vi.stubEnv('NODE_ENV', 'production')
      vi.stubEnv('ENVIRONMENT', environment)
      vi.stubEnv('PG_STATEMENT_TIMEOUT_MS', '30000')
      expect(statementTimeout()).toBe(30_000)

      applyApiStatementTimeout()

      expect(statementTimeout()).toBe(5000)
    },
  )
})
