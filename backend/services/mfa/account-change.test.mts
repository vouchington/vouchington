import { revokeOtherAuthenticatedSessions } from '@services/jwt-session/user-session-revocation'
import { readSessionDeviceAuthority } from '@services/jwt-session/device-authority'
import { clearTestDeviceAuthority } from '@voucha/test-helpers/entities/device-authority'
import { describe, expect, it } from 'vitest'
import {
  captureTestAccountSecurityEmail,
  countTestAccountSecurityEmailAdmissions,
} from '@voucha/test-helpers/account-security-email'
import sql from 'sql-template-strings'
import { v7 } from 'uuid'
import {
  beginTransaction,
  createTestUser,
  getTestPrivateUserById,
  insertTestPasskey,
  insertTestTotpAuthenticator,
} from '@voucha/test-helpers'
import { addVerifiedEmailForUser } from '@voucha/test-helpers/entities/email-addresses'
import { getPrimaryEmailAddress, setPrimaryEmailAddress } from '../my/email-addresses.mts'
import { isSessionRevoked } from '@services/jwt-session'
import { addUserRole } from '../users/roles-permissions.mts'
import { getUserMfaStatus } from './status.mts'
import {
  createTestAccountChangeActor,
  createTestAccountChangeProof,
  consumeTestAccountChangeProof,
} from '@voucha/test-helpers/account-change'
import { waitForBlockedTestWriters } from '@voucha/test-helpers/postgres-lock-wait'
import { withReauthenticatedAccountChange } from './account-change.mts'
import { assertReadableAccountSession } from './active-account-session.mts'
import {
  deletePasskeyWithMfaProtection,
  deleteTotpAuthenticatorWithMfaProtection,
} from './protected-mfa-delete.mts'

// Exercise the shared mutation boundary with the real stores and email queue.
describe('account settings changes', () => {
  it('requires relogin for an active account session without durable device authority', async () => {
    const user = await createTestUser()
    const { session } = await createTestAccountChangeActor(user.id)
    await clearTestDeviceAuthority(user.id, session.sid)

    await using query = await beginTransaction()
    await expect(assertReadableAccountSession(user.id, session, query, true)).rejects.toMatchObject(
      {
        code: 'SESSION_RELOGIN_REQUIRED',
      },
    )
    expect(await readSessionDeviceAuthority(session.sid, query)).toMatchObject({
      revoked_at: null,
      device_token_digest: null,
    })
  })

  it('notifies the old primary, revokes the other session and consumes its proof once', async () => {
    const user = await createTestUser()
    const actor = await createTestAccountChangeActor(user.id)
    const other = await createTestAccountChangeActor(user.id)
    const address = `tests+fresh-${v7()}@voucha.ai`
    await addVerifiedEmailForUser(user.id, address)
    const token = await createTestAccountChangeProof(user.id, actor.session)
    const notification = await captureTestAccountSecurityEmail(user.email_address!, () =>
      withReauthenticatedAccountChange(user.id, actor.session, token, query =>
        setPrimaryEmailAddress(user.id, address, { query }),
      ),
    )
    expect(notification).toMatchObject({
      name: 'processSendAccountSecurityEmail',
      data: { input: { emailAddress: user.email_address }, variables: {} },
    })
    const issuedAt = Math.floor(Date.now() / 1000) - 1
    await expect(
      isSessionRevoked(other.sessionToken.payload.sid, { userId: user.id, issuedAt }),
    ).resolves.toBe(true)
    await expect(
      isSessionRevoked(actor.sessionToken.payload.sid, { userId: user.id, issuedAt }),
    ).resolves.toBe(false)
    await expect(
      withReauthenticatedAccountChange(user.id, actor.session, token, async () => {}),
    ).rejects.toMatchObject({ status: 403 })
  })

  it('allows only one concurrent mutation to consume the same proof', async () => {
    const user = await createTestUser()
    const actor = await createTestAccountChangeActor(user.id)
    const token = await createTestAccountChangeProof(user.id, actor.session)
    let changed = 0
    const results = await Promise.allSettled(
      [0, 1].map(() =>
        withReauthenticatedAccountChange(user.id, actor.session, token, async () => {
          changed += 1
        }),
      ),
    )
    expect(changed).toBe(1)
    expect(results.filter(result => result.status === 'rejected')).toHaveLength(1)
  })

  it('rolls back an account change without queuing a security email', async () => {
    const user = await createTestUser()
    const actor = await createTestAccountChangeActor(user.id)
    const other = await createTestAccountChangeActor(user.id)
    const address = `tests+rollback-${v7()}@voucha.ai`
    await addVerifiedEmailForUser(user.id, address)
    const token = await createTestAccountChangeProof(user.id, actor.session)
    const failure = new Error('owned change rejected before commit')
    const notifications = await countTestAccountSecurityEmailAdmissions(
      user.email_address!,
      async () => {
        await expect(
          withReauthenticatedAccountChange(user.id, actor.session, token, async query => {
            await setPrimaryEmailAddress(user.id, address, { query })
            await revokeOtherAuthenticatedSessions(user.id, actor.session.sid, { query })
            throw failure
          }),
        ).rejects.toBe(failure)
      },
    )
    expect(notifications).toBe(0)
    await expect(getPrimaryEmailAddress(user.id)).resolves.toBe(user.email_address)
    await expect(isSessionRevoked(other.session.sid, { userId: user.id })).resolves.toBe(false)
    await expect(consumeTestAccountChangeProof(user.id, actor.session, token)).resolves.toBe(true)
  })

  it('rejects an actor revoked by a concurrently committed account change', async () => {
    const user = await createTestUser()
    const actor = await createTestAccountChangeActor(user.id)
    const other = await createTestAccountChangeActor(user.id)
    const [actorToken, otherToken] = await Promise.all([
      createTestAccountChangeProof(user.id, actor.session),
      createTestAccountChangeProof(user.id, other.session),
    ])
    const outcomes = await Promise.allSettled([
      withReauthenticatedAccountChange(user.id, actor.session, actorToken, async () => 'actor'),
      withReauthenticatedAccountChange(user.id, other.session, otherToken, async () => 'other'),
    ])
    expect(outcomes.filter(outcome => outcome.status === 'fulfilled')).toHaveLength(1)
    expect(outcomes.filter(outcome => outcome.status === 'rejected')).toMatchObject([
      { reason: { status: 401 } },
    ])
  })

  it('requires an MFA enrollment before granting the administrator role', async () => {
    const user = await createTestUser()
    await expect(addUserRole(user.id, 'administrator')).rejects.toMatchObject({ status: 403 })
  })

  it('never leaves an administrator without MFA when a grant races removal of the last factor', async () => {
    const user = await createTestUser()
    const factor = await insertTestTotpAuthenticator(user.id, 'role-race')
    const actor = await createTestAccountChangeActor(user.id)
    const token = await createTestAccountChangeProof(user.id, actor.session)
    const outcomes = await Promise.allSettled([
      addUserRole(user.id, 'administrator'),
      deleteTotpAuthenticatorWithMfaProtection(user.id, factor.id, token, actor.session),
    ])
    expect(settledSummary(outcomes)).toMatchObject({ winners: 1 })
    expect([403, 409]).toContain(settledSummary(outcomes).loserStatus)
    await expect(administratorWithoutMfa(user.id)).resolves.toBe(false)
  })

  it('never removes both factors of an administrator when passkey and TOTP removals race', async () => {
    const user = await createTestUser()
    const passkey = await insertTestPasskey(user.id, `factor-race-${v7()}`)
    const totp = await insertTestTotpAuthenticator(user.id, 'factor-race')
    await addUserRole(user.id, 'administrator')
    // A session holds one proof, so each removal needs its own session for either to win.
    const [passkeyActor, totpActor] = await Promise.all([
      createTestAccountChangeActor(user.id),
      createTestAccountChangeActor(user.id),
    ])
    const [passkeyToken, totpToken] = await Promise.all([
      createTestAccountChangeProof(user.id, passkeyActor.session),
      createTestAccountChangeProof(user.id, totpActor.session),
    ])

    // Hold the user row until both removals queue on it, so both read before either commits.
    await using holder = await beginTransaction()
    await holder(sql`/* holdFactorRaceUser */ SELECT id FROM users
      WHERE id = ${user.id} FOR NO KEY UPDATE`)
    const racing = Promise.allSettled([
      deletePasskeyWithMfaProtection(user.id, passkey.id, passkeyToken, passkeyActor.session),
      deleteTotpAuthenticatorWithMfaProtection(user.id, totp.id, totpToken, totpActor.session),
    ])
    await waitForBlockedTestWriters(holder, 'lockOAuthAccountConnectionUser', 2)
    await holder.commit()
    const outcomes = (await racing).map(outcome =>
      outcome.status === 'fulfilled' ? 'removed' : (outcome.reason as { status?: number }).status,
    )

    // The loser conflicts with the winner. A serializable write elsewhere can abort both.
    expect([
      ['removed', 409],
      [409, 'removed'],
      [409, 409],
    ]).toContainEqual(outcomes)
    const { passkeysCount, totpCount } = await getUserMfaStatus(user.id)
    expect(passkeysCount + totpCount).toBe(outcomes.includes('removed') ? 1 : 2)
  })

  // The race above cannot reach this check: the winner revokes the loser's session first.
  it.each(['passkey', 'totp'] as const)(
    'keeps the last administrator %s even with fresh authentication',
    async kind => {
      const user = await createTestUser()
      const factor =
        kind === 'passkey'
          ? await insertTestPasskey(user.id, `last-admin-${v7()}`)
          : await insertTestTotpAuthenticator(user.id, 'last-admin')
      await addUserRole(user.id, 'administrator')
      const actor = await createTestAccountChangeActor(user.id)
      const remove =
        kind === 'passkey'
          ? deletePasskeyWithMfaProtection
          : deleteTotpAuthenticatorWithMfaProtection
      await expect(
        remove(
          user.id,
          factor.id,
          await createTestAccountChangeProof(user.id, actor.session),
          actor.session,
        ),
      ).rejects.toMatchObject({ code: 'STAFF_MFA_REQUIRED' })
    },
  )
})

function settledSummary(outcomes: PromiseSettledResult<unknown>[]) {
  const loser = outcomes.find(outcome => outcome.status === 'rejected')
  return {
    winners: outcomes.filter(outcome => outcome.status === 'fulfilled').length,
    loserStatus: (loser?.reason as { status?: number } | undefined)?.status,
  }
}

async function administratorWithoutMfa(userId: string) {
  const current = await getTestPrivateUserById(userId)
  const mfa = await getUserMfaStatus(userId)
  return Boolean(current?.roles.includes('administrator')) && !mfa.hasMfa
}
