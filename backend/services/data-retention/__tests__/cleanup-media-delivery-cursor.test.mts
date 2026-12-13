import { describe, expect, it, onTestFinished } from 'vitest'
import {
  createTestUserDirect,
  getTestImageSurfacePlacements,
  insertTestImage,
  setTestUserProfileImage,
} from '@voucha/test-helpers'
import {
  insertAgedMediaDeliveryTransitionForTest,
  resetMediaDeliveryRetentionCursorForTest,
} from '@voucha/test-helpers/entities/media-delivery-retention'
import { beforePostgresTransactionQueryForTest } from '@voucha/test-helpers/injected-postgres-transactions'
import { withCommittedPostgresTransactionForTest } from '@voucha/test-helpers/postgres-transaction'
import { createExactRetentionWindow } from '@voucha/test-helpers/retention-window'
import { stageImagePlacementDeliveryRecord } from '../../media-delivery-safety/index.mts'
import { cleanupOldMediaDeliveryChanges } from '../cleanup-media-delivery-changes.mts'

describe('media delivery retention cursor', () => {
  it('keeps the farther checkpoint when a slower page finishes last', async () => {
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
    const { aged, now, retentionDays, lowerBoundDate } = createExactRetentionWindow(90, 4)
    // Recent completions keep every candidate visible if the cursor moves backwards.
    const ids = await Promise.all(
      [0, 1, 2, 3].map(offset =>
        insertAgedMediaDeliveryTransitionForTest(
          id,
          generation,
          'allow',
          new Date(aged.getTime() + offset),
          now,
        ),
      ),
    )
    const options = { now, retentionDays, lowerBoundDate, maxBatches: 1, batchSize: 1 }
    onTestFinished(() =>
      withCommittedPostgresTransactionForTest(resetMediaDeliveryRetentionCursorForTest),
    )
    const first = await withCommittedPostgresTransactionForTest(async query => {
      await resetMediaDeliveryRetentionCursorForTest(query)
      return cleanupOldMediaDeliveryChanges({ ...options, query })
    })
    expect(first.continuation).toBe(ids[0])

    const restore = beforePostgresTransactionQueryForTest(
      'checkpointMediaDeliveryChangeRetentionPage',
      values => values[0] === ids[1],
      async () => {
        const faster = await cleanupOldMediaDeliveryChanges({ ...options, batchSize: 2 })
        expect(faster.continuation).toBe(ids[2])
      },
    )
    onTestFinished(restore)
    const slower = await cleanupOldMediaDeliveryChanges(options)
    expect(slower.continuation).toBe(ids[1])
    expect(await cleanupOldMediaDeliveryChanges(options)).toMatchObject({
      hasMore: false,
      continuation: null,
    })
  })
})
