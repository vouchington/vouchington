import { describe, expect, it } from 'vitest'
import {
  createTestUserDirect,
  getTestImageSurfacePlacements,
  insertTestImage,
  setTestUserProfileImage,
} from '@voucha/test-helpers'
import {
  insertAgedMediaDeliveryTransitionForTest,
  createMediaDeliveryCursorForTest,
} from '@voucha/test-helpers/entities/media-delivery-retention'
import { beforePostgresTransactionQueryForTest } from '@voucha/test-helpers/injected-postgres-transactions'
import { createExactRetentionWindow } from '@voucha/test-helpers/retention-window'
import { stageImagePlacementDeliveryRecord } from '../../media-delivery-safety/index.mts'
import { cleanupOldMediaDeliveryChanges } from '../cleanup-media-delivery-changes.mts'

describe('media delivery retention cursor', () => {
  it.each([
    { outcome: 'advances', batchSize: 2 },
    { outcome: 'finishes', batchSize: 3 },
  ])(
    'rejects the stale first page after another lane $outcome the sweep',
    async ({ batchSize }) => {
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
      const { aged, now, retentionDays, lowerBoundDate } = createExactRetentionWindow(90, 3)
      // Recent completions keep every candidate visible if the cursor moves backwards.
      const ids = await Promise.all(
        [0, 1, 2].map(offset =>
          insertAgedMediaDeliveryTransitionForTest(
            id,
            generation,
            'allow',
            new Date(aged.getTime() + offset),
            now,
          ),
        ),
      )
      const run = await createMediaDeliveryCursorForTest()
      const page = (size: number) =>
        run(query =>
          cleanupOldMediaDeliveryChanges({
            now,
            retentionDays,
            lowerBoundDate,
            maxBatches: 1,
            batchSize: size,
            query,
          }),
        )

      let faster: Awaited<ReturnType<typeof page>> | undefined
      const restore = beforePostgresTransactionQueryForTest(
        'checkpointMediaDeliveryChangeRetentionPage',
        values => values[0] === ids[0],
        async () => {
          faster = await page(batchSize)
        },
      )
      try {
        expect((await page(1)).continuation).toBe(ids[0])
      } finally {
        restore()
      }
      expect(faster).toMatchObject({ continuation: batchSize === 3 ? null : ids[1] })
      // A finished sweep starts fresh. An advanced sweep has only its last row left.
      expect((await page(1)).continuation).toBe(batchSize === 3 ? ids[0] : null)
    },
  )
})
