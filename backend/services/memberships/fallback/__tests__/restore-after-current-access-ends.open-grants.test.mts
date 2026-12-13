import { randomUUID } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import {
  attachTestStripeProductionProviderObservation,
  createTestFamilyMembership,
  createTestMembership,
  createTestSku,
  createTestUser,
  endTestMembershipProjection,
  getTestGrantQueue,
  getTestMembershipGrant,
  getTestMembershipGrantRemainingMilliseconds,
  beginTransaction,
} from '@voucha/test-helpers'
import { runBeforePostgresStatementForTest } from '@voucha/test-helpers/injected-failures'
import { getTestPostgresBackendProcessId } from '@voucha/test-helpers/postgres-lock-wait'
import { withTestOwnedPostgresWait } from '@voucha/test-helpers/postgres-client-lock-observer'
import { updateTestMembershipExpiresAtRelativeToDatabaseNow } from '@voucha/test-helpers/entities/membership-expiry'
import { expireExhaustedPausedGrants } from '../../grants/expire-exhausted-paused-grants.mts'
import { pauseOpenGrantActivations } from '../../grants/pause-open-activations.mts'
import { revokeMembershipGrant } from '../../grants/revoke.mts'
import { getMembershipByUserId } from '../../get.mts'
import { updateMembershipFromEvent } from '../../update.mts'
import { restoreFallbackAfterCurrentAccessEndsInTransaction } from '../restore-after-current-access-ends.mts'

describe('fallback after a family projection ends over an open grant', () => {
  async function endFamilyOverGrant(userId: string, elapsed: boolean) {
    const grant = await createTestMembership({
      user_id: userId,
      stripe_subscription_id: null,
      effective_at: new Date(Date.now() - (elapsed ? 367 : 2) * 86_400_000),
    })
    await endTestMembershipProjection(grant.id)
    if (elapsed) await updateTestMembershipExpiresAtRelativeToDatabaseNow(grant.id, -86_400_000)
    return endFamily(userId)
  }

  async function endFamily(userId: string) {
    const sku = await createTestSku({ plan: 'pro', provider_application_id: randomUUID() })
    const family = await createTestFamilyMembership({
      applicationId: sku.provider_application_id,
      expiresAt: new Date(Date.now() + 86_400_000),
      membershipProductId: sku.id,
      membershipProviderProductId: sku.membership_provider_product_id,
      userId,
    })
    await updateMembershipFromEvent(
      { membershipId: family.id, status: 'expired', terminalEffectiveAt: new Date() },
      async () => false,
    )
    return family.id
  }

  async function releaseGrant() {
    const user = await createTestUser()
    const released = await createTestMembership({ user_id: user.id, stripe_subscription_id: null })
    const [releasedId] = (await getTestGrantQueue(user.id)).grant_ids
    await using handoff = await beginTransaction()
    await pauseOpenGrantActivations(user.id, new Date(), handoff)
    await expireExhaustedPausedGrants(user.id, new Date(), handoff)
    await handoff.commit()
    await endTestMembershipProjection(released.id)
    return { user, releasedId }
  }

  it('rolls back a released grant activation if revoke wins during family fallback', async () => {
    const admin = await createTestUser({ administrator: true })
    const { user, releasedId } = await releaseGrant()
    const familyId = await endFamily(user.id)
    await expectRevokeWins(
      admin.id,
      user.id,
      familyId,
      releasedId!,
      'reprojectPausedGrant',
      'Membership grant became ineligible during activation',
    )
    await expect(getMembershipByUserId(user.id)).resolves.toBeNull()
  })

  it('rolls back a covered grant with an open activation if revoke wins during family fallback', async () => {
    const admin = await createTestUser({ administrator: true })
    const user = await createTestUser()
    const familyId = await endFamilyOverGrant(user.id, false)
    const [grantId] = (await getTestGrantQueue(user.id)).grant_ids
    await expectRevokeWins(
      admin.id,
      user.id,
      familyId,
      grantId!,
      'recordMembershipChanges',
      'Membership grant revoked during fallback',
    )
    await expect(getMembershipByUserId(user.id)).resolves.toBeNull()
  })

  async function expectRevokeWins(
    adminId: string,
    userId: string,
    familyId: string,
    grantId: string,
    queryMarker: string,
    expectedError: string,
  ) {
    const holder = Promise.withResolvers<number>()
    const release = Promise.withResolvers<void>()
    const restore = runBeforePostgresStatementForTest(
      '/* revokeMembershipGrant: revoke */',
      async transaction => {
        holder.resolve(await getTestPostgresBackendProcessId(transaction))
        await release.promise
      },
    )
    const revoke = revokeMembershipGrant(adminId, grantId, 'withdraw grant')
    try {
      const holderProcessId = await Promise.race([
        holder.promise,
        revoke.then(() => {
          throw new Error('Revoke finished before fallback')
        }),
      ])
      await withTestOwnedPostgresWait(
        {
          holderProcessId,
          pool: 'write',
          lock: { kind: 'transaction' },
          queryMarker,
          releaseHolder: async () => release.resolve(),
        },
        async waitForLock => {
          const pending = restoreFallbackAfterCurrentAccessEnds(userId, familyId)
          const outcome = Promise.allSettled([pending])
          await waitForLock(pending)
          release.resolve()
          expect(await outcome).toMatchObject([
            {
              status: 'rejected',
              reason: { message: expectedError },
            },
          ])
        },
      )
    } finally {
      release.resolve()
      restore()
      await revoke
    }
    await expect(getTestMembershipGrant(grantId)).resolves.toMatchObject({
      revoked_by_id: adminId,
    })
  }

  it('closes the spent covered activation before restoring a released grant', async () => {
    const { user, releasedId } = await releaseGrant()
    const familyId = await endFamilyOverGrant(user.id, true)
    const before = await getTestGrantQueue(user.id)
    expect(before.open_activation_count).toBe(1)
    expect(before.active_grant_ids).not.toContain(releasedId)
    await expect(restoreFallbackAfterCurrentAccessEnds(user.id, familyId)).resolves.toBe(true)
    await expect(getTestGrantQueue(user.id)).resolves.toMatchObject({
      active_grant_ids: [releasedId],
      open_activation_count: 1,
    })
  })

  it('revokes the restored grant when family fallback commits during revoke', async () => {
    const admin = await createTestUser({ administrator: true })
    const user = await createTestUser()
    const familyId = await endFamilyOverGrant(user.id, false)
    const [grantId] = (await getTestGrantQueue(user.id)).grant_ids
    await using fallback = await beginTransaction()
    const holderProcessId = await getTestPostgresBackendProcessId(fallback)
    await expect(
      restoreFallbackAfterCurrentAccessEndsInTransaction(user.id, familyId, fallback),
    ).resolves.toBe(true)
    let committed: Promise<void> | undefined
    const commit = () => (committed ??= fallback.commit())
    await withTestOwnedPostgresWait(
      {
        holderProcessId,
        pool: 'write',
        lock: { kind: 'transaction' },
        queryMarker: 'revokeMembershipGrant: lock grant',
        releaseHolder: commit,
      },
      async waitForLock => {
        const pending = revokeMembershipGrant(admin.id, grantId!, 'covered grant')
        await waitForLock(pending)
        await commit()
        return pending
      },
    )
    await expect(getMembershipByUserId(user.id)).resolves.toBeNull()
    await expect(getTestGrantQueue(user.id)).resolves.toMatchObject({ open_activation_count: 0 })
  })

  it('pauses an open grant before restoring a higher-priority direct source', async () => {
    const user = await createTestUser()
    const openSku = await createTestSku({ plan: 'plus' })
    const openGrant = await createTestMembership({
      user_id: user.id,
      plan: 'plus',
      sku_id: openSku.id,
      stripe_subscription_id: null,
    })
    const [openGrantId] = (await getTestGrantQueue(user.id)).grant_ids
    expect(openGrantId).toBeDefined()
    await endTestMembershipProjection(openGrant.id)
    const directSku = await createTestSku({
      plan: 'pro',
      provider_application_id: `direct-open-grant-${randomUUID()}`,
    })
    const directSubscriptionId = `sub_direct_open_grant_${randomUUID()}`
    const direct = await createTestMembership({
      user_id: user.id,
      plan: 'pro',
      sku_id: directSku.id,
      stripe_subscription_id: directSubscriptionId,
      provider_environment: 'production',
      provider_application_id: directSku.provider_application_id,
    })
    await attachTestStripeProductionProviderObservation({
      membership_id: direct.id,
      membership_provider_product_id: directSku.membership_provider_product_id,
    })
    await endTestMembershipProjection(direct.id)
    const familySku = await createTestSku({
      plan: 'plus',
      provider_application_id: `family-open-grant-direct-${randomUUID()}`,
    })
    const family = await createTestFamilyMembership({
      applicationId: familySku.provider_application_id,
      expiresAt: new Date('2030-01-01T00:00:00.000Z'),
      membershipProductId: familySku.id,
      membershipProviderProductId: familySku.membership_provider_product_id,
      userId: user.id,
    })
    const remainingBefore = await getTestMembershipGrantRemainingMilliseconds(openGrantId!)
    const familyEndedAt = new Date()

    await updateMembershipFromEvent(
      { membershipId: family.id, status: 'expired', terminalEffectiveAt: familyEndedAt },
      async () => false,
    )
    await expect(restoreFallbackAfterCurrentAccessEnds(user.id, family.id)).resolves.toBe(true)

    await expect(getMembershipByUserId(user.id)).resolves.toMatchObject({
      plan: 'pro',
      status: 'active',
      stripe_subscription_id: directSubscriptionId,
    })
    await expect(getTestGrantQueue(user.id)).resolves.toMatchObject({
      active_grant_ids: [],
      open_activation_count: 0,
    })
    await expect(getTestMembershipGrant(openGrantId!)).resolves.toMatchObject({
      activation_ended_at: familyEndedAt,
    })
    const remainingAfter = await getTestMembershipGrantRemainingMilliseconds(openGrantId!)
    expect(remainingBefore).toBeDefined()
    expect(Math.abs(remainingAfter! - remainingBefore!)).toBeLessThanOrEqual(5_000)
  })
})

async function restoreFallbackAfterCurrentAccessEnds(
  userId: string,
  membershipId: string,
): Promise<boolean> {
  await using transaction = await beginTransaction()
  const restored = await restoreFallbackAfterCurrentAccessEndsInTransaction(
    userId,
    membershipId,
    transaction,
  )
  await transaction.commit()
  return restored
}
