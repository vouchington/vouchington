import { randomUUID } from 'node:crypto'
import { placeUserPreservationHold, releaseUserPreservationHold } from '@services/users'
import { createTestMembership, createTestUser, softDeleteUserAt } from '@voucha/test-helpers'
import {
  acquireHistoryRetentionSweepTestLock,
  snapshotHistoryCursorForTest,
  restoreHistoryCursorForTest,
} from '@voucha/test-helpers/history-retention-reads'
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
  it('commits independent and refund history before a ledger failure and defers lineage', async () => {
    const lock = await acquireHistoryRetentionSweepTestLock()
    const config = 'dynamic_configuration_revisions'
    const refund = 'membership_refund_attributions'
    const priorConfig = await snapshotHistoryCursorForTest(config)
    const priorRefund = await snapshotHistoryCursorForTest(refund)
    const priorBinding = await snapshotHistoryCursorForTest(kind)
    try {
      await restoreHistoryCursorForTest(config, null)
      await restoreHistoryCursorForTest(refund, null)
      await restoreHistoryCursorForTest(kind, null)
      const { base, ...range } = createHistoryRetentionWindow(10)
      await expect(
        runDataRetentionCleanup(
          { batchSize: 1, maxBatches: 1 },
          {
            families: ['histories', 'paymentLedgers'],
            histories: {
              kinds: [config, refund, kind],
              ...range,
              persistentCursorForTest: true,
              now: new Date(Date.UTC(base.getUTCFullYear() + 8, 0, 1)),
            },
            paymentLedgers: { maxBatches: 0 },
          },
        ),
      ).rejects.toThrow('Payment ledger retention requires positive limits')
      expect(await snapshotHistoryCursorForTest(config)).toMatchObject({ is_sweep_complete: true })
      expect(await snapshotHistoryCursorForTest(refund)).toMatchObject({ is_sweep_complete: true })
      expect(await snapshotHistoryCursorForTest(kind)).toBeNull()
    } finally {
      await restoreHistoryCursorForTest(config, priorConfig)
      await restoreHistoryCursorForTest(refund, priorRefund)
      await restoreHistoryCursorForTest(kind, priorBinding)
      await lock.release()
    }
  })

  it('resumes after a deleted release even when the next binding has a smaller id', async () => {
    const lock = await acquireHistoryRetentionSweepTestLock()
    const prior = await snapshotHistoryCursorForTest(kind)
    try {
      await restoreHistoryCursorForTest(kind, null)
      const { base, ...range } = createHistoryRetentionWindow(10)
      const owner = await createTestUser()
      const membership = await createTestMembership({
        user_id: owner.id,
        stripe_subscription_id: `sub_${randomUUID()}`,
      })
      const first = uuidv7({ msecs: base.getTime() + 1 })
      const tied = uuidv7({ msecs: base.getTime() + 2 })
      const last = uuidv7({ msecs: base.getTime() })
      await seedReleasedLineageBindings(
        membership.membership_source_id,
        null,
        base,
        first,
        last,
        new Date(base.getTime() + 1),
        tied,
      )
      const sweep = async () =>
        (
          await runDataRetentionCleanup(
            { batchSize: 1, maxBatches: 1 },
            {
              families: ['histories'],
              histories: {
                kinds: [kind],
                ...range,
                persistentCursorForTest: true,
                now: new Date(Date.UTC(base.getUTCFullYear() + 8, 0, 1)),
              },
            },
          )
        ).histories[kind]
      expect(await sweep()).toEqual({ scanned: 1, changed: 1, hasMore: true })
      expect(await readRemainingLineageBindingIds([first, tied, last])).toEqual([last, tied])
      expect(await snapshotHistoryCursorForTest(kind)).toMatchObject({
        cursor_id: first,
        cursor_released_at: expect.stringMatching(/001[+-]/),
      })
      expect(await sweep()).toEqual({ scanned: 1, changed: 1, hasMore: true })
      expect(await readRemainingLineageBindingIds([tied, last])).toEqual([last])
      expect(await sweep()).toEqual({ scanned: 1, changed: 1, hasMore: false })
      expect(await snapshotHistoryCursorForTest(kind)).toMatchObject({
        cursor_id: null,
        cursor_released_at: null,
      })
    } finally {
      await restoreHistoryCursorForTest(kind, prior)
      await lock.release()
    }
  })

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
      await expect(sweep(now)).resolves.toEqual({ scanned: 1, changed: 0, hasMore: false })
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
        scanned: 1,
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
