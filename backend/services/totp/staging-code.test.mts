import { Secret } from 'otpauth'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { matchTotpTimeStep } from './codes.mts'
import { stagingAdminCode } from './staging-code.mts'

describe('stagingAdminCode', () => {
  afterEach(() => vi.unstubAllEnvs())

  it('returns only a current code accepted by the sign-in verifier', () => {
    const secret = new Secret({ size: 20 }).base32
    vi.stubEnv('QA_ADMIN_TOTP_SECRET', secret)
    const code = stagingAdminCode([])
    expect(code).toMatch(/^\d{6}$/)
    expect(matchTotpTimeStep(secret, code, Date.now())).not.toBeNull()
  })

  it('refuses arguments even with a configured secret', () => {
    vi.stubEnv('QA_ADMIN_TOTP_SECRET', new Secret({ size: 20 }).base32)
    expect(() => stagingAdminCode(['unexpected'])).toThrow(/QA_ADMIN_TOTP_SECRET/)
  })

  it.each([undefined, 'invalid'])('rejects missing or malformed configuration (%s)', value => {
    vi.stubEnv('QA_ADMIN_TOTP_SECRET', value)
    expect(() => stagingAdminCode([])).toThrow(/QA_ADMIN_TOTP_SECRET/)
  })
})
