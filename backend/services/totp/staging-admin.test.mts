import { Secret } from 'otpauth'
import { beginTransaction } from '@voucha/test-helpers'
import { createTotp } from './codes.mts'
import { verifyTotpCode } from './verify-code.mts'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { seedStagingAdminTotp } from '@data-stores/psql/migration-runner/staging-admin'

describe('seedStagingAdminTotp', () => {
  afterEach(() => vi.unstubAllEnvs())

  it.each([undefined, 'production', 'development', 'test', 'staging'])(
    'skips enrollment without both staging and a secret (%s)',
    async environment => {
      vi.stubEnv('ENVIRONMENT', environment)
      vi.stubEnv(
        'QA_ADMIN_TOTP_SECRET',
        environment === 'staging' ? undefined : new Secret().base32,
      )
      const writer = vi.fn<() => never>(() => {
        throw new Error('Unexpected database access')
      })
      await seedStagingAdminTotp(writer)
      expect(writer).not.toHaveBeenCalled()
    },
  )

  it('enrolls the official admin and preserves replay protection across migrations', async () => {
    const secret = new Secret({ size: 20 })
    await using query = await beginTransaction()
    const { rows } = await query<{ id: string }>(`/* staging admin fixture */
      SELECT id FROM users WHERE username = 'jong' AND platform_account_kind = 'official'`)
    const userId = rows[0]!.id
    vi.stubEnv('ENVIRONMENT', 'staging')
    vi.stubEnv('QA_ADMIN_TOTP_SECRET', secret.base32)
    await seedStagingAdminTotp(query)
    const now = Date.now()
    const code = createTotp(secret).generate({ timestamp: now })
    expect(await verifyTotpCode(userId, code, { query, now })).toMatchObject({
      authenticatorId: expect.any(String),
    })
    await seedStagingAdminTotp(query)
    expect(await verifyTotpCode(userId, code, { query, now })).toBeNull()
  })
})
