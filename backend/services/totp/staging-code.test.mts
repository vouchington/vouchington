import { Secret } from 'otpauth'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { matchTotpTimeStep } from './codes.mts'

describe('staging-admin-code', () => {
  const argv = process.argv
  beforeEach(() => {
    vi.resetModules()
    process.argv = ['node', 'staging-code.mts']
  })
  afterEach(() => {
    process.argv = argv
    vi.unstubAllEnvs()
    vi.restoreAllMocks()
  })

  it('prints only a current code accepted by the sign-in verifier', async () => {
    const secret = new Secret({ size: 20 }).base32
    vi.stubEnv('QA_ADMIN_TOTP_SECRET', secret)
    const output = vi.spyOn(console, 'log').mockImplementation(() => {})
    await import('./staging-code.mts')
    expect(output).toHaveBeenCalledExactlyOnceWith(expect.stringMatching(/^\d{6}$/))
    expect(matchTotpTimeStep(secret, output.mock.calls[0]![0], Date.now())).not.toBeNull()
  })

  it('refuses arguments even with a configured secret', async () => {
    vi.stubEnv('QA_ADMIN_TOTP_SECRET', new Secret({ size: 20 }).base32)
    process.argv.push('unexpected')
    await expect(import('./staging-code.mts')).rejects.toThrow(/QA_ADMIN_TOTP_SECRET/)
  })

  it.each([undefined, 'invalid'])(
    'rejects missing or malformed configuration (%s)',
    async value => {
      vi.stubEnv('QA_ADMIN_TOTP_SECRET', value)
      await expect(import('./staging-code.mts')).rejects.toThrow(/QA_ADMIN_TOTP_SECRET/)
    },
  )
})
