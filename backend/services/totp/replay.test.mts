import { describe, expect, it } from 'vitest'
import * as OTPAuth from 'otpauth'
import { createTestUserDirect } from '@voucha/test-helpers'
import { createTotpAuthenticator, verifyTotpSetup, verifyTotpCode } from './index.mts'

const now = 1_800_000_000_000

async function createAuthenticator() {
  const user = await createTestUserDirect()
  const setup = await createTotpAuthenticator(user.id, 'Replay regression')
  const totp = new OTPAuth.TOTP({
    secret: OTPAuth.Secret.fromBase32(setup.secret),
    algorithm: 'SHA1',
    digits: 6,
    period: 30,
  })
  await verifyTotpSetup(
    user.id,
    setup.authenticator.id,
    totp.generate({ timestamp: now - 30_000 }),
    { now: now - 30_000 },
  )
  return { user, totp, authenticator: setup.authenticator }
}

describe('TOTP step consumption', () => {
  it('allows exactly one concurrent use and rejects previous steps', async () => {
    const { user, totp, authenticator } = await createAuthenticator()
    const code = totp.generate({ timestamp: now })
    const results = await Promise.all([
      verifyTotpCode(user.id, code, { now }),
      verifyTotpCode(user.id, code, { now }),
    ])
    expect(results.filter(Boolean)).toHaveLength(1)
    expect(await verifyTotpCode(user.id, code, { now })).toBeNull()
    const oldCode = totp.generate({ timestamp: now - 30_000 })
    expect(await verifyTotpCode(user.id, oldCode, { now })).toBeNull()
    expect(
      await verifyTotpCode(user.id, totp.generate({ timestamp: now + 30_000 }), {
        now: now + 30_000,
      }),
    ).toMatchObject({ authenticatorId: authenticator.id })
  })

  it('does not reuse the step consumed during setup', async () => {
    const { user, totp } = await createAuthenticator()
    expect(
      await verifyTotpCode(user.id, totp.generate({ timestamp: now - 30_000 }), {
        now: now - 30_000,
      }),
    ).toBeNull()
  })

  it('accepts one step of clock drift and no more', async () => {
    const { user, totp, authenticator } = await createAuthenticator()
    const later = now + 90_000
    for (const drift of [-60_000, 60_000]) {
      const code = totp.generate({ timestamp: later + drift })
      expect(await verifyTotpCode(user.id, code, { now: later })).toBeNull()
    }
    for (const drift of [-30_000, 30_000]) {
      const code = totp.generate({ timestamp: later + drift })
      expect(await verifyTotpCode(user.id, code, { now: later })).toMatchObject({
        authenticatorId: authenticator.id,
      })
    }
  })

  it('consumes the step of a setup code from a fast device clock', async () => {
    const user = await createTestUserDirect()
    const setup = await createTotpAuthenticator(user.id, 'Fast clock')
    const totp = new OTPAuth.TOTP({ secret: OTPAuth.Secret.fromBase32(setup.secret) })
    const ahead = totp.generate({ timestamp: now + 30_000 })
    await verifyTotpSetup(user.id, setup.authenticator.id, ahead, { now })

    expect(await verifyTotpCode(user.id, ahead, { now: now + 30_000 })).toBeNull()
  })
})
