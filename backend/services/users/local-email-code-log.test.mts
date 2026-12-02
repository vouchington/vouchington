import { afterEach, describe, expect, it, vi } from 'vitest'
import { logLocalDevelopmentEmailCode } from './local-email-code-log.mts'

describe('logLocalDevelopmentEmailCode', () => {
  afterEach(() => {
    vi.unstubAllEnvs()
    vi.restoreAllMocks()
  })

  it('prints the code in local development', () => {
    vi.stubEnv('NODE_ENV', 'development')
    vi.stubEnv('ENVIRONMENT', '')
    const info = vi.spyOn(console, 'info').mockImplementation(() => {})

    logLocalDevelopmentEmailCode('re_auth', 'ABCD1234')

    expect(info).toHaveBeenCalledWith('[local dev] email re_auth code: ABCD1234')
  })

  it.each([
    ['test', ''],
    ['development', 'staging'],
    ['production', 'production'],
  ])('stays silent with NODE_ENV=%s and ENVIRONMENT=%s', (nodeEnv, environment) => {
    vi.stubEnv('NODE_ENV', nodeEnv)
    vi.stubEnv('ENVIRONMENT', environment)
    const info = vi.spyOn(console, 'info').mockImplementation(() => {})

    logLocalDevelopmentEmailCode('login', 'ABCD1234')

    expect(info).not.toHaveBeenCalled()
  })
})
