import { randomUUID } from 'node:crypto'
import { createTestMembership, createTestUser } from '@voucha/test-helpers'
import { acquireHistoryRetentionSweepTestLock } from '@voucha/test-helpers/history-retention-reads'
import { createHistoryRetentionWindow } from '@voucha/test-helpers/history-retention-seeds'
import {
  attemptDirectLineageBindingDelete,
  readRemainingLineageBindingIds,
  retireLineageBindingRefundAttribution,
  seedLineageBindingRefundAttribution,
  seedReleasedLineageBindings,
  withLockedLineageBindingParents,
} from '@voucha/test-helpers/membership-lineage-retention'
import { v7 as uuidv7 } from 'uuid'
import { describe, expect, it } from 'vitest'
import { runDataRetentionCleanup } from '../cleanup.mts'

const kind = 'membership_lineage_bindings'

describe('membership lineage binding retention', () => {
  it('keeps released bindings through the fiscal window and until their dependents retire', async () => {
    const lock = await acquireHistoryRetentionSweepTestLock()
    try {
      const { base, ...range } = createHistoryRetentionWindow(10)
      const owner = await createTestUser()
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
      await seedLineageBindingRefundAttribution(
        expiringId,
        membership.id,
        owner.id,
        uuidv7({ msecs: base.getTime() }),
      )

      const sweep = async (at: Date) =>
        (
          await runDataRetentionCleanup(
            { batchSize: 1, maxBatches: 2 },
            { families: ['histories'], histories: { kinds: [kind], ...range, now: at } },
          )
        ).histories[kind]

      await expect(sweep(now)).resolves.toEqual({ scanned: 2, changed: 0, hasMore: false })
      await retireLineageBindingRefundAttribution(expiringId, membership.id)
      await expect(attemptDirectLineageBindingDelete(expiringId)).rejects.toThrow(
        'membership lineage bindings cannot be deleted',
      )

      await expect(
        withLockedLineageBindingParents(owner.id, lineageId, () => sweep(now)),
      ).resolves.toEqual({ scanned: 2, changed: 1, hasMore: false })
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
