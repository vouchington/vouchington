import { randomUUID } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { createTestMembership, createTestSku, createTestUser } from '@voucha/test-helpers'
import { readPreservationHoldsForTest } from '@voucha/test-helpers/entities/user-legal-preservation-holds'
import {
  readRemainingHistoryIds,
  reserveHistoryRetentionFixtureIds,
} from '@voucha/test-helpers/history-retention-reads'
import {
  createHistoryRetentionWindow,
  insertReleasedRefundAttributionAt,
} from '@voucha/test-helpers/history-retention-seeds'
import { runRetentionWithPendingHoldForTest } from '@voucha/test-helpers/preservation-hold-retention-race'
import { cleanupHistories } from '../cleanup-histories.mts'

const day = 24 * 60 * 60 * 1_000
const kind = 'membership_refund_attributions' as const

async function seedAttribution(owner: { id: string }, base: Date) {
  const applicationId = randomUUID()
  const sku = await createTestSku({ provider_application_id: applicationId })
  const membership = await createTestMembership({
    user_id: owner.id,
    sku_id: sku.id,
    provider_application_id: applicationId,
    provider_environment: 'test',
    stripe_subscription_id: `sub_${randomUUID()}`,
    binding_bound_at: new Date(base.getTime() - 1),
  })
  return insertReleasedRefundAttributionAt(
    membership.membership_source_id,
    membership.id,
    owner.id,
    new Date(base.getTime() + 1),
    base,
  )
}

describe('membership refund attribution retention', () => {
  it('keeps an attribution whose account hold commits before the delete', async () => {
    const ownedIds = await reserveHistoryRetentionFixtureIds(kind)
    const { base, ...range } = createHistoryRetentionWindow(day)
    const [admin, held, unheld] = await Promise.all([
      createTestUser({ administrator: true }),
      createTestUser(),
      createTestUser(),
    ])
    const [heldId, unheldId] = await Promise.all([
      seedAttribution(held, base),
      seedAttribution(unheld, base),
    ])
    ownedIds.push(heldId, unheldId)

    const hold = await runRetentionWithPendingHoldForTest(
      admin,
      held.id,
      'deleteExpiredMembershipRefundAttributions',
      heldId,
      () =>
        cleanupHistories({
          kinds: [kind],
          ...range,
          batchSize: 10,
          maxBatches: 1,
          now: new Date(Date.UTC(base.getUTCFullYear() + 8, 0, 1)),
        }),
    )

    expect(await readPreservationHoldsForTest(held.id)).toEqual([
      expect.objectContaining({ id: hold.id, released_at: null }),
    ])
    expect(await readRemainingHistoryIds(kind, [heldId, unheldId])).toEqual([heldId])
  })
})
