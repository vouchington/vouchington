import { describe, expect, it } from 'vitest'
import { createTestUser } from '@voucha/test-helpers'
import { createTestCopyrightTrustedFlagger } from '@voucha/test-helpers/copyright-trusted-flaggers'
import { readPreservationHoldsForTest } from '@voucha/test-helpers/entities/user-legal-preservation-holds'
import {
  readRemainingHistoryIds,
  reserveHistoryRetentionFixtureIds,
} from '@voucha/test-helpers/history-retention-reads'
import {
  createHistoryRetentionWindow,
  insertTrustedFlaggerChangeAt,
} from '@voucha/test-helpers/history-retention-seeds'
import { runRetentionWithPendingHoldForTest } from '@voucha/test-helpers/preservation-hold-retention-race'
import { cleanupHistories } from '../cleanup-histories.mts'

const day = 24 * 60 * 60 * 1_000
const kind = 'copyright_trusted_flagger_changes' as const

async function seedChain(flaggerId: string, changedById: string, base: Date, offset: number) {
  const ids: string[] = []
  let previousId: string | null = null
  for (const [index, changeType] of (['suspended', 'reinstated', 'suspended'] as const).entries()) {
    previousId = await insertTrustedFlaggerChangeAt(
      flaggerId,
      changedById,
      previousId,
      changeType,
      new Date(base.getTime() + index * day + offset),
    )
    ids.push(previousId)
  }
  return ids
}

describe('copyright trusted flagger history retention hold race', () => {
  it('keeps a chain whose flagger user hold commits before the delete', async () => {
    const ownedIds = await reserveHistoryRetentionFixtureIds(kind)
    const { base, ...range } = createHistoryRetentionWindow(10 * day)
    const [admin, heldUser, unheldUser] = await Promise.all([
      createTestUser({ administrator: true }),
      createTestUser(),
      createTestUser(),
    ])
    const [heldFlagger, unheldFlagger] = await Promise.all([
      createTestCopyrightTrustedFlagger(admin, heldUser.id),
      createTestCopyrightTrustedFlagger(admin, unheldUser.id),
    ])
    const heldIds = await seedChain(heldFlagger.id, admin.id, base, 0)
    const unheldIds = await seedChain(unheldFlagger.id, admin.id, base, 20)
    ownedIds.push(...heldIds, ...unheldIds)

    const hold = await runRetentionWithPendingHoldForTest(
      admin,
      heldUser.id,
      'deleteOldTrustedFlaggerHistoryPage',
      heldIds[0]!,
      () =>
        cleanupHistories({
          kinds: [kind],
          ...range,
          batchSize: 20,
          maxBatches: 2,
          now: new Date(base.getTime() + 1_100 * day),
        }),
    )

    expect(await readPreservationHoldsForTest(heldUser.id)).toEqual([
      expect.objectContaining({ id: hold.id, released_at: null }),
    ])
    expect(await readRemainingHistoryIds(kind, heldIds)).toEqual(heldIds)
    expect(await readRemainingHistoryIds(kind, unheldIds)).toEqual([unheldIds[2]])
  })
})
