import { describe, expect, it } from 'vitest'
import { createDbscTestSession } from '@voucha/test-helpers/dbsc-session'
import { softDeleteUser, suspendTestUser } from '@voucha/test-helpers/entities/users'
import { observeDbscChallengeConsumption } from '@voucha/test-helpers/transaction-boundary'
import { rotateAuthenticatedDeviceToken } from './device-authority-rotation.mts'
import { refreshSessionState } from './flows.mts'
import { revokeSession } from './user-session-revocation.mts'
import { readSessionDeviceAuthority } from './device-authority.mts'

describe('device-bound session live authority', () => {
  it('rejects a durably revoked session before offering another challenge', async () => {
    const fixture = await createDbscTestSession()
    const registered = await fixture.register()
    await revokeSession(registered.sid)
    await expect(fixture.challenge(registered.dt)).rejects.toMatchObject({ status: 401 })
    expect((await readSessionDeviceAuthority(registered.sid))!.revoked_at).toBeInstanceOf(Date)
  })

  it('does not authorize a retained credential after its user is deleted', async () => {
    const fixture = await createDbscTestSession()
    const registered = await fixture.register()
    await softDeleteUser(fixture.user.id)
    await expect(fixture.challenge(registered.dt)).rejects.toMatchObject({ status: 401 })
  })

  it('consumes a challenge with no transaction open, and only once under concurrency', async () => {
    const fixture = await createDbscTestSession()
    const registered = await fixture.register()
    const nonce = await fixture.challenge(registered.dt)
    const openTransactions = observeDbscChallengeConsumption()

    const results = await Promise.allSettled([
      fixture.authorizeRefresh(registered.dt, nonce),
      fixture.authorizeRefresh(registered.dt, nonce),
    ])

    expect(openTransactions).toEqual([false, false])
    expect(results.filter(result => result.status === 'fulfilled')).toHaveLength(1)
    expect(results.find(result => result.status === 'rejected')).toMatchObject({
      reason: { status: 403, code: 'DBSC_PROOF_REQUIRED' },
    })
  })

  it.each([
    ['session is revoked', (_uid: string, sid: string) => revokeSession(sid)],
    ['account is deleted', (uid: string) => softDeleteUser(uid)],
  ])(
    'refuses a new credential when the %s between the session check and the challenge',
    async (_case, interrupt) => {
      const fixture = await createDbscTestSession()
      const registered = await fixture.register()
      const nonce = await fixture.challenge(registered.dt)
      observeDbscChallengeConsumption(() => interrupt(fixture.user.id, registered.sid))

      const proof = await fixture.authorizeRefresh(registered.dt, nonce)

      // Straight to the SQL boundary: the Valkey revocation marker must not be what refuses it.
      await expect(
        rotateAuthenticatedDeviceToken({
          deviceToken: registered.dt,
          uid: fixture.user.id,
          did: registered.did,
          sid: registered.sid,
          dbscProof: proof,
        }),
      ).rejects.toMatchObject({ status: 401 })
    },
  )

  it('preserves the same suspended-user renewal policy for bound and unbound sessions', async () => {
    const unbound = await createDbscTestSession()
    const bound = await createDbscTestSession()
    const registered = await bound.register()
    await suspendTestUser(unbound.user.id)
    await suspendTestUser(bound.user.id)
    const unboundResult = await refreshSessionState(unbound.base)
    const nonce = await bound.challenge(registered.dt)
    const proof = await bound.authorizeRefresh(registered.dt, nonce)
    const boundResult = await refreshSessionState({
      ...bound.base,
      deviceToken: registered.dt,
      dbscProof: proof,
    })
    expect(unboundResult.uid).toBe(unbound.user.id)
    expect(boundResult.uid).toBe(bound.user.id)
  })
})
