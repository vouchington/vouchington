import { randomUUID } from 'node:crypto'
import { placeUserPreservationHold, releaseUserPreservationHold } from '@services/users'
import {
  createMembershipBindingForRebindForTest,
  getTestMembershipRefundTargetInTimeZone,
  insertTestRefundSourceBoundaryChange,
  releaseMembershipSourceForRebindForTest,
  createTestMembership,
  createTestUser,
  softDeleteUserAt,
} from '@voucha/test-helpers'
import { createTestRetainedMembershipIdentity } from '@voucha/test-helpers/entities/retained-identities'
import { acquireHistoryRetentionSweepTestLock } from '@voucha/test-helpers/history-retention-reads'
import { createHistoryRetentionWindow } from '@voucha/test-helpers/history-retention-seeds'
import {
  attemptDirectLineageBindingDelete,
  attemptFlaggedLineageBindingDelete,
  readRemainingLineageBindingIds,
  retireLineageBindingRefundAttribution,
  seedLineageBindingRefundAttribution,
  seedReleasedLineageBindings,
  withLockedLineageBindingProvider,
} from '@voucha/test-helpers/membership-lineage-retention'
import { v7 as uuidv7 } from 'uuid'
import { describe, expect, it } from 'vitest'
import { runDataRetentionCleanup } from '../cleanup.mts'
import { cleanupSoftDeletedUser } from '../cleanup-soft-deleted-user.mts'

const kind = 'membership_lineage_bindings'

describe('membership lineage binding retention', () => {
  it('keeps released bindings until account purge, fiscal expiry, and dependent retirement', async () => {
    const lock = await acquireHistoryRetentionSweepTestLock()
    try {
      const { base, ...range } = createHistoryRetentionWindow(10)
      const [owner, admin] = await Promise.all([
        createTestUser(),
        createTestUser({ administrator: true }),
      ])
      const membership = await createTestMembership({
        user_id: owner.id,
        stripe_subscription_id: `sub_${randomUUID()}`,
      })
      const expiringId = uuidv7({ msecs: base.getTime() })
      const recentId = uuidv7({ msecs: base.getTime() + 1 })
      const now = new Date(Date.UTC(base.getUTCFullYear() + 8, 0, 1))
      const cutoff = new Date(Date.UTC(base.getUTCFullYear() + 1, 0, 1))
      const lineageId = await seedReleasedLineageBindings(
        membership.membership_source_id,
        owner.id,
        base,
        expiringId,
        recentId,
        cutoff,
      )
      const sweep = async (at: Date) =>
        (
          await runDataRetentionCleanup(
            { batchSize: 1, maxBatches: 2 },
            { families: ['histories'], histories: { kinds: [kind], ...range, now: at } },
          )
        ).histories[kind]

      await softDeleteUserAt(owner.id, base)
      await placeUserPreservationHold(admin, owner.id, 'matter-lineage-retention')
      await expect(cleanupSoftDeletedUser(owner.id, now)).resolves.toMatchObject({ deleted: 0 })
      await expect(sweep(now)).resolves.toEqual({ scanned: 0, changed: 0, hasMore: false })
      await expect(readRemainingLineageBindingIds([expiringId, recentId])).resolves.toEqual([
        expiringId,
        recentId,
      ])

      await releaseUserPreservationHold(admin, owner.id)
      await expect(cleanupSoftDeletedUser(owner.id, now)).resolves.toMatchObject({ deleted: 1 })
      await seedLineageBindingRefundAttribution(
        expiringId,
        membership.id,
        owner.id,
        uuidv7({ msecs: base.getTime() }),
      )
      await expect(sweep(now)).resolves.toEqual({ scanned: 2, changed: 0, hasMore: false })
      await expect(attemptFlaggedLineageBindingDelete(expiringId)).rejects.toMatchObject({
        constraint: 'membership_refund_attribution_membership_lineage_binding_i_fkey',
      })
      await expect(retireLineageBindingRefundAttribution(expiringId, membership.id)).resolves.toBe(
        1,
      )
      await expect(attemptDirectLineageBindingDelete(expiringId)).rejects.toThrow(
        'membership lineage bindings cannot be deleted',
      )

      await expect(withLockedLineageBindingProvider(lineageId, () => sweep(now))).resolves.toEqual({
        scanned: 2,
        changed: 1,
        hasMore: false,
      })
      await expect(readRemainingLineageBindingIds([expiringId, recentId])).resolves.toEqual([
        recentId,
      ])
      await expect(sweep(new Date(Date.UTC(now.getUTCFullYear() + 1, 0, 1)))).resolves.toEqual({
        scanned: 1,
        changed: 1,
        hasMore: false,
      })
    } finally {
      await lock.release()
    }
  })
})

async function createReboundSubscription(boundAt: Date) {
  const [owner, successor] = await Promise.all([createTestUser(), createTestUser()])
  const subscriptionId = `sub_refund_rebound_${randomUUID()}`
  const membership = await createTestMembership({
    user_id: owner.id,
    stripe_subscription_id: subscriptionId,
    provider_environment: 'test',
    provider_application_id: 'voucha-web',
    binding_bound_at: boundAt,
  })
  const sourceId = membership.membership_source_id
  const change = await insertTestRefundSourceBoundaryChange({
    sourceId,
    userId: owner.id,
    at: boundAt,
  })
  const handoff = new Date(boundAt.getTime() + 2000)
  await releaseMembershipSourceForRebindForTest(sourceId, handoff)
  await createMembershipBindingForRebindForTest(sourceId, successor.id, handoff)
  await insertTestRefundSourceBoundaryChange({ sourceId, userId: successor.id, at: handoff })
  return {
    subscriptionId,
    target: { membershipId: change.membershipId, membershipSourceId: sourceId, userId: owner.id },
  }
}

describe('Stripe refund attribution across ownership changes', () => {
  const BOUNDARY = Date.parse('2080-01-01T00:00:00Z')
  it('attributes a charge before the first recorded binding to the initial owner after rebind', async () => {
    const { subscriptionId, target } = await createReboundSubscription(new Date(BOUNDARY))
    expect(
      await getTestMembershipRefundTargetInTimeZone(
        subscriptionId,
        'test',
        new Date(BOUNDARY - 1000),
        'UTC',
      ),
    ).toEqual(target)
  })

  it('replays a refund just inside the fiscal window against the charge owner after older bindings retire', async () => {
    const lock = await acquireHistoryRetentionSweepTestLock()
    try {
      const { base, ...range } = createHistoryRetentionWindow(10)
      const cutoff = new Date(Date.UTC(base.getUTCFullYear() + 1, 0, 1))
      const now = new Date(Date.UTC(cutoff.getUTCFullYear() + 7, 0, 1))
      const [owner, successor] = await Promise.all([createTestUser(), createTestUser()])
      const subscriptionId = `sub_refund_retention_${randomUUID()}`
      const handoff = new Date(cutoff.getTime() + 2000)
      const current = await createTestMembership({
        user_id: successor.id,
        stripe_subscription_id: subscriptionId,
        provider_environment: 'test',
        provider_application_id: 'voucha-web',
        binding_bound_at: handoff,
      })
      const sourceId = current.membership_source_id
      const expiredId = uuidv7({ msecs: base.getTime() })
      const ownerBindingId = uuidv7({ msecs: base.getTime() + 1 })
      await seedReleasedLineageBindings(
        sourceId,
        owner.id,
        base,
        expiredId,
        ownerBindingId,
        handoff,
      )
      // The change has aged out, so only the release date protects its attribution.
      const membershipId = await createTestRetainedMembershipIdentity()
      await seedLineageBindingRefundAttribution(
        ownerBindingId,
        membershipId,
        owner.id,
        uuidv7({ msecs: base.getTime() + 2 }),
      )
      await softDeleteUserAt(owner.id, handoff)
      await expect(cleanupSoftDeletedUser(owner.id, now)).resolves.toMatchObject({ deleted: 1 })
      const sweep = async (at: Date) =>
        (
          await runDataRetentionCleanup(
            { batchSize: 3, maxBatches: 2 },
            {
              families: ['histories'],
              histories: { kinds: ['membership_refund_attributions', kind], ...range, now: at },
            },
          )
        ).histories
      const result = await sweep(now)
      expect(result.membership_refund_attributions).toMatchObject({ scanned: 1, changed: 0 })
      expect(result[kind]).toMatchObject({ scanned: 2, changed: 1 })
      expect(await readRemainingLineageBindingIds([expiredId, ownerBindingId])).toEqual([
        ownerBindingId,
      ])
      expect(
        await getTestMembershipRefundTargetInTimeZone(
          subscriptionId,
          'test',
          new Date(cutoff.getTime() + 1000),
          'UTC',
        ),
      ).toEqual({ membershipId, membershipSourceId: sourceId, userId: owner.id })

      // Isolate the binding cutoff from the attribution foreign key.
      expect(await retireLineageBindingRefundAttribution(ownerBindingId, membershipId)).toBe(1)
      expect((await sweep(now))[kind]).toMatchObject({ scanned: 1, changed: 0 })
      expect((await sweep(new Date(Date.UTC(now.getUTCFullYear() + 1, 0, 1))))[kind]).toMatchObject(
        { scanned: 1, changed: 1 },
      )
    } finally {
      await lock.release()
    }
  })
})
