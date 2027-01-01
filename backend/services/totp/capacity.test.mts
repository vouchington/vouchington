import { Secret } from 'otpauth'
import { describe, expect, it, onTestFinished } from 'vitest'
import {
  createTestUserDirect,
  getTotpAuthenticatorVerifiedAt,
  insertTestTotpAuthenticator,
} from '@voucha/test-helpers'
import { createVerifiedMfaTestSession } from '@voucha/test-helpers/authenticated-session'
import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'
import {
  USER_TOTP_AUTHENTICATORS_MAX,
  userProductLimitsConfig,
} from '@services/user-product-limits'
import { createTotp } from './codes.mts'
import {
  createTotpAuthenticator,
  getTotpAuthenticatorsByUserId,
  verifyTotpCode,
  verifyTotpSetup,
} from './index.mts'

const limitReached = { status: 400, code: 'TOTP_AUTHENTICATOR_LIMIT_REACHED' }

function codeFor(secret: string, now: number): string {
  return createTotp(Secret.fromBase32(secret), 'Capacity').generate({ timestamp: now })
}

function capAt(max: number): void {
  onTestFinished(
    overrideDynamicConfigFieldsForTest(userProductLimitsConfig, { totp_authenticators_max: max }),
  )
}

describe('authenticator capacity', () => {
  it('refuses a new setup at the cap and ignores abandoned setups below it', async () => {
    capAt(2)
    const user = await createTestUserDirect()
    await insertTestTotpAuthenticator(user.id, 'first')
    await createTotpAuthenticator(user.id, 'Abandoned one')
    await createTotpAuthenticator(user.id, 'Abandoned two')
    await insertTestTotpAuthenticator(user.id, 'second')

    await expect(createTotpAuthenticator(user.id, 'Excess')).rejects.toMatchObject(limitReached)
  })

  it('refuses to verify a setup that started before the cap was reached', async () => {
    capAt(2)
    const user = await createTestUserDirect()
    await insertTestTotpAuthenticator(user.id, 'first')
    const setups = [
      await createTotpAuthenticator(user.id, 'Fits'),
      await createTotpAuthenticator(user.id, 'Excess'),
    ]
    const now = Date.now()
    await verifyTotpSetup(user.id, setups[0].authenticator.id, codeFor(setups[0].secret, now), {
      now,
    })

    await expect(
      verifyTotpSetup(user.id, setups[1].authenticator.id, codeFor(setups[1].secret, now), { now }),
    ).rejects.toMatchObject(limitReached)
    expect(await getTotpAuthenticatorVerifiedAt(setups[1].authenticator.id)).toBeNull()
  })

  it('accepts every authenticator at the hard maximum after the cap is lowered', async () => {
    const user = await createTestUserDirect()
    // Fixed secrets and time: random ones can share a six-digit code.
    const now = 1_800_000_000_000
    const secrets = Array.from(
      { length: USER_TOTP_AUTHENTICATORS_MAX },
      (_, index) => new Secret({ buffer: new Uint8Array(20).fill(index + 1).buffer }).base32,
    )
    const stored = await Promise.all(
      secrets.map((secret, index) =>
        insertTestTotpAuthenticator(user.id, String(index), undefined, secret),
      ),
    )
    capAt(1)

    for (const [index, secret] of secrets.entries()) {
      expect(await verifyTotpCode(user.id, codeFor(secret, now), { now })).toEqual({
        authenticatorId: stored[index].id,
      })
    }
    const { results } = await getTotpAuthenticatorsByUserId(user.id, {
      limit: USER_TOTP_AUTHENTICATORS_MAX,
    })
    expect(results).toHaveLength(USER_TOTP_AUTHENTICATORS_MAX)
  })

  it('keeps test sign-ins of a shared user below the hard maximum', async () => {
    const user = await createTestUserDirect({ withEmail: true })
    for (let signIn = 0; signIn <= USER_TOTP_AUTHENTICATORS_MAX; signIn++) {
      await createVerifiedMfaTestSession(user.id)
    }

    const { results } = await getTotpAuthenticatorsByUserId(user.id)
    expect(results.length).toBeLessThan(USER_TOTP_AUTHENTICATORS_MAX)
  })
})
