import { describe, expect, it, onTestFinished } from 'vitest'
import {
  beginTransaction,
  createTestUser,
  createTestUserDirect,
  getTestImageSurfacePlacements,
  insertTestImage,
  setTestUserProfileImage,
} from '@voucha/test-helpers'
import {
  deleteMediaDeliveryTransitionForTest,
  insertAgedFailedMediaDeliveryTransitionForTest,
  insertAgedMediaDeliveryTransitionForTest,
  mediaDeliveryTransitionExistsForTest,
  resetMediaDeliveryRetentionCursorForTest,
  setMediaDeliveryDesiredStateForTest,
  updateMediaDeliveryTransitionForTest,
} from '@voucha/test-helpers/entities/media-delivery-retention'
import { getTestMediaDeliveryRecordSnapshot } from '@voucha/test-helpers/entities/media-delivery-retry'
import { membership } from '@voucha/test-helpers/media-delivery-membership-fixtures'
import {
  insertPreservationHoldForTest,
  readPreservationHoldsForTest,
  releaseOpenPreservationHoldsForTest,
  releasePreservationHoldAtForTest,
} from '@voucha/test-helpers/entities/user-legal-preservation-holds'
import { withCommittedPostgresTransactionForTest } from '@voucha/test-helpers/postgres-transaction'
import { runRetentionWithPendingHoldForTest } from '@voucha/test-helpers/preservation-hold-retention-race'
import {
  createExactRetentionWindow,
  createIsolatedRetentionWindow,
} from '@voucha/test-helpers/retention-window'
import { stageImagePlacementDeliveryRecord } from '../../media-delivery-safety/index.mts'
import { replayFailedMediaDeliveryRegistryRecords } from '../../media-delivery-safety/delivery-registry-reconciliation.mts'
import { cleanupOldMediaDeliveryChanges } from '../cleanup-media-delivery-changes.mts'

describe('media delivery transition retention', () => {
  it('retires the current failed event while preserving delivery state and operator replay', async () => {
    const user = await createTestUserDirect()
    const imageId = await insertTestImage(user.id)
    await setTestUserProfileImage(user.id, imageId)
    const [placement] = await getTestImageSurfacePlacements({ userId: user.id })
    if (!placement) throw new Error('Missing owned placement')
    const { mediaDeliveryRegistryRecordId: id, generation } =
      await stageImagePlacementDeliveryRecord({
        placementId: placement.placement_id,
        revision: placement.placement_revision,
        imageId,
        state: 'allow',
      })
    const { aged, now, retentionDays, lowerBoundDate } = createExactRetentionWindow(90)
    const failedChangeId = await insertAgedFailedMediaDeliveryTransitionForTest(
      id,
      generation,
      aged,
    )
    const snapshot = await getTestMediaDeliveryRecordSnapshot(id)
    expect(snapshot).toMatchObject({
      state: 'failed',
      desired_state: 'allow',
      delivery_attempt_count: 5,
      failure_message: 'test provider outage',
    })
    expect(new Date(String(snapshot?.completed_at))).toEqual(aged)

    const page = await withCommittedPostgresTransactionForTest(async query => {
      await resetMediaDeliveryRetentionCursorForTest(query)
      return cleanupOldMediaDeliveryChanges({
        now,
        retentionDays,
        lowerBoundDate,
        maxBatches: 1,
        query,
      })
    })
    expect(page).toMatchObject({ deleted: 1, hasMore: false })
    expect(await mediaDeliveryTransitionExistsForTest(failedChangeId)).toBe(false)
    expect(await getTestMediaDeliveryRecordSnapshot(id)).toEqual(snapshot)
    expect(await membership(id)).toEqual([
      expect.objectContaining({ failed_change_id: failedChangeId, lease_token: null }),
    ])
    expect(await replayFailedMediaDeliveryRegistryRecords({ recordIds: [id] })).toMatchObject({
      replayed: 1,
    })
    expect(await getTestMediaDeliveryRecordSnapshot(id)).toMatchObject({
      state: 'pending',
      delivery_attempt_count: 0,
      claimed_at: null,
      completed_at: null,
    })
  })

  it('keeps an aged transition when its account hold commits before retention', async () => {
    const [admin, held, unheld] = await Promise.all([
      createTestUser({ administrator: true }),
      createTestUserDirect(),
      createTestUserDirect(),
    ])
    const { now, at, lowerBoundDate } = createIsolatedRetentionWindow()
    const [preserved, control] = await Promise.all(
      [held, unheld].map(async owner => {
        const imageId = await insertTestImage(owner.id)
        await setTestUserProfileImage(owner.id, imageId)
        const [placement] = await getTestImageSurfacePlacements({ userId: owner.id })
        if (!placement) throw new Error('Missing owned placement')
        const { mediaDeliveryRegistryRecordId, generation } =
          await stageImagePlacementDeliveryRecord({
            placementId: placement.placement_id,
            revision: placement.placement_revision,
            imageId,
            state: 'allow',
          })
        return insertAgedMediaDeliveryTransitionForTest(
          mediaDeliveryRegistryRecordId,
          generation,
          'allow',
          at(100),
        )
      }),
    )

    const hold = await runRetentionWithPendingHoldForTest(
      admin,
      held.id,
      'deleteMediaDeliveryChangePage',
      preserved,
      () =>
        withCommittedPostgresTransactionForTest(async query => {
          await resetMediaDeliveryRetentionCursorForTest(query)
          await cleanupOldMediaDeliveryChanges({
            now,
            lowerBoundDate,
            maxBatches: 1,
            batchSize: 2,
            changeIds: [control, preserved],
            query,
          })
        }),
    )

    expect(await readPreservationHoldsForTest(held.id)).toEqual([
      expect.objectContaining({ id: hold.id, released_at: null }),
    ])
    expect(await mediaDeliveryTransitionExistsForTest(control)).toBe(false)
    expect(await mediaDeliveryTransitionExistsForTest(preserved)).toBe(true)
  })

  it('restricts deletion to aged transitions and keeps withheld evidence and recent completions', async () => {
    const user = await createTestUserDirect()
    const imageId = await insertTestImage(user.id)
    await setTestUserProfileImage(user.id, imageId)
    const [placement] = await getTestImageSurfacePlacements({ userId: user.id })
    if (!placement) throw new Error('Missing owned placement')
    const staged = await stageImagePlacementDeliveryRecord({
      placementId: placement.placement_id,
      revision: placement.placement_revision,
      imageId,
      state: 'allow',
    })
    const { now, at, lowerBoundDate } = createIsolatedRetentionWindow()
    const oldDate = at(100)
    const oldAllow = await insertAgedMediaDeliveryTransitionForTest(
      staged.mediaDeliveryRegistryRecordId,
      staged.generation,
      'allow',
      oldDate,
    )
    const recentlyCompleted = await insertAgedMediaDeliveryTransitionForTest(
      staged.mediaDeliveryRegistryRecordId,
      staged.generation,
      'allow',
      oldDate,
      now,
    )
    const withheldGeneration = await setMediaDeliveryDesiredStateForTest(
      staged.mediaDeliveryRegistryRecordId,
      'withheld',
    )
    const oldWithheld = await insertAgedMediaDeliveryTransitionForTest(
      staged.mediaDeliveryRegistryRecordId,
      withheldGeneration,
      'withheld',
      oldDate,
    )
    const allowGeneration = await setMediaDeliveryDesiredStateForTest(
      staged.mediaDeliveryRegistryRecordId,
      'allow',
    )
    const oldAllowAfterWithheld = await insertAgedMediaDeliveryTransitionForTest(
      staged.mediaDeliveryRegistryRecordId,
      allowGeneration,
      'allow',
      oldDate,
    )
    await insertAgedMediaDeliveryTransitionForTest(
      staged.mediaDeliveryRegistryRecordId,
      allowGeneration,
      'allow',
      now,
    )
    await expect(updateMediaDeliveryTransitionForTest(oldAllow)).rejects.toThrow(/immutable/i)
    await expect(deleteMediaDeliveryTransitionForTest(oldAllow)).rejects.toThrow(/immutable/i)

    await using query = await beginTransaction()
    await resetMediaDeliveryRetentionCursorForTest(query)
    const page = await cleanupOldMediaDeliveryChanges({
      now,
      maxBatches: 1,
      batchSize: 4,
      lowerBoundDate,
      query,
    })
    expect(page).toMatchObject({ deleted: 2, hasMore: false })
    expect(await mediaDeliveryTransitionExistsForTest(oldAllow, query)).toBe(false)
    expect(await mediaDeliveryTransitionExistsForTest(oldAllowAfterWithheld, query)).toBe(false)
    expect(await mediaDeliveryTransitionExistsForTest(oldWithheld, query)).toBe(true)
    expect(await mediaDeliveryTransitionExistsForTest(recentlyCompleted, query)).toBe(true)

    await resetMediaDeliveryRetentionCursorForTest(query)
    expect(
      await cleanupOldMediaDeliveryChanges({
        now,
        maxBatches: 1,
        batchSize: 1,
        lowerBoundDate,
        query,
      }),
    ).toMatchObject({ deleted: 0, hasMore: false, continuation: null })
    expect(await mediaDeliveryTransitionExistsForTest(oldWithheld, query)).toBe(true)
  })

  async function sweepHeldPlacement(releasedDaysAgo: number | null | 'never-held') {
    const user = await createTestUserDirect()
    const admin = await createTestUserDirect()
    const imageId = await insertTestImage(user.id)
    await setTestUserProfileImage(user.id, imageId)
    const [placement] = await getTestImageSurfacePlacements({ userId: user.id })
    if (!placement) throw new Error('Missing owned placement')
    const staged = await stageImagePlacementDeliveryRecord({
      placementId: placement.placement_id,
      revision: placement.placement_revision,
      imageId,
      state: 'allow',
    })
    const { now, at, lowerBoundDate } = createIsolatedRetentionWindow()
    const [held, released, free] = await Promise.all([
      insertAgedMediaDeliveryTransitionForTest(
        staged.mediaDeliveryRegistryRecordId,
        staged.generation,
        'allow',
        at(100),
      ),
      insertAgedMediaDeliveryTransitionForTest(
        staged.mediaDeliveryRegistryRecordId,
        staged.generation,
        'allow',
        at(99),
      ),
      insertAgedMediaDeliveryTransitionForTest(
        staged.mediaDeliveryRegistryRecordId,
        staged.generation,
        'allow',
        at(98),
      ),
    ])
    const sweep = async () => {
      await using query = await beginTransaction()
      await resetMediaDeliveryRetentionCursorForTest(query)
      await cleanupOldMediaDeliveryChanges({
        now,
        lowerBoundDate,
        maxBatches: 1,
        batchSize: 10,
        query,
      })
      return await Promise.all(
        [held, released, free].map(id => mediaDeliveryTransitionExistsForTest(id, query)),
      )
    }

    if (releasedDaysAgo !== 'never-held') {
      onTestFinished(() => releaseOpenPreservationHoldsForTest([user.id], admin.id))
      const holdId = await insertPreservationHoldForTest(user.id, admin.id)
      if (releasedDaysAgo !== null) {
        await releasePreservationHoldAtForTest(holdId, admin.id, at(releasedDaysAgo))
      }
    }
    return sweep()
  }

  it('keeps superseded transitions while a hold is open or was released inside the window', async () => {
    expect(await sweepHeldPlacement(null)).toEqual([true, true, true])
    expect(await sweepHeldPlacement(10)).toEqual([true, true, true])
  })

  it('deletes them once a hold was released before the window or never existed', async () => {
    expect(await sweepHeldPlacement(95)).toEqual([false, false, false])
    expect(await sweepHeldPlacement('never-held')).toEqual([false, false, false])
  })
})
