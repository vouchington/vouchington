import { afterEach, describe, expect, it, vi } from 'vitest'
import * as mediaDeliveryRegistryProvider from '@modules/aws/media-delivery-registry'
import { getTestDeliveryRepairMarker } from '@voucha/test-helpers/entities/media-delivery-repair'
import {
  beginTransaction,
  createTestUserDirect,
  getTestImageSurfacePlacements,
  getTestMediaDeliveryRecord,
  getTestMediaDeliveryRecordSnapshot,
  getTestPostImagePlacement,
  insertTestImage,
  insertTestPost,
  insertTestPostImage,
  scheduleTestMediaDeliveryRetry,
  setTestUserProfileImage,
} from '@voucha/test-helpers'
import { syncImageSurfacePlacement } from './surface-placement-sync.mts'
import { getImagePlacementDeliveryKey } from '@ts-shared/url-signing'
import {
  repairFailedImageDeliveryMutation,
  processMediaDeliveryRegistryRecord,
  prepublishImagePlacementDenial,
  stageImagePlacementDeliveryRecord,
} from './index.mts'

describe('media delivery registry processor', () => {
  afterEach(() => {
    vi.restoreAllMocks()
    vi.unstubAllEnvs()
  })

  it('projects a staged placement then retries its provider failure after backoff', async () => {
    const user = await createTestUserDirect()
    const imageId = await insertTestImage(user.id)
    await setTestUserProfileImage(user.id, imageId)
    const [placement] = await getTestImageSurfacePlacements({ userId: user.id })
    if (!placement) throw new Error('surface placement was not created')
    stubPublication()
    const put = vi
      .spyOn(mediaDeliveryRegistryProvider, 'putMediaDeliveryRegistryRecord')
      .mockResolvedValueOnce({ $metadata: {} })
      .mockRejectedValueOnce(new Error('registry outage'))
      .mockResolvedValueOnce({ $metadata: {} })
    vi.spyOn(mediaDeliveryRegistryProvider, 'invalidateMediaDeliveryPath').mockResolvedValue({
      $metadata: {},
    })
    const deliveryKey = getImagePlacementDeliveryKey({
      placementId: placement.placement_id,
      revision: placement.placement_revision,
      imageId,
    })
    const { mediaDeliveryRegistryRecordId } = await stageImagePlacementDeliveryRecord({
      placementId: placement.placement_id,
      revision: placement.placement_revision,
      imageId,
      state: 'allow',
    })
    await expect(processMediaDeliveryRegistryRecord(mediaDeliveryRegistryRecordId)).resolves.toBe(
      'completed',
    )
    expect(put).toHaveBeenCalledWith({
      deliveryKey,
      state: 'allow',
      generation: expect.stringMatching(/^\d+$/),
      s3Key: expect.stringMatching(/^[0-9a-f]{64}-[0-9a-f-]+$/),
    })
    expect(await getTestMediaDeliveryRecord(mediaDeliveryRegistryRecordId)).toMatchObject({
      desired_state: 'allow',
      state: 'completed',
    })
    await stageImagePlacementDeliveryRecord({
      placementId: placement.placement_id,
      revision: placement.placement_revision,
      imageId,
      state: 'withheld',
    })
    await expect(processMediaDeliveryRegistryRecord(mediaDeliveryRegistryRecordId)).rejects.toThrow(
      'registry outage',
    )
    expect(await getTestMediaDeliveryRecord(mediaDeliveryRegistryRecordId)).toMatchObject({
      desired_state: 'withheld',
      state: 'pending',
    })
    await expect(processMediaDeliveryRegistryRecord(mediaDeliveryRegistryRecordId)).resolves.toBe(
      'not_claimed',
    )
    expect(put).toHaveBeenCalledTimes(2)
    const retry = await getTestMediaDeliveryRecordSnapshot(mediaDeliveryRegistryRecordId)
    if (typeof retry?.next_attempt_at !== 'string')
      throw new Error('Missing persisted retry due time')
    await scheduleTestMediaDeliveryRetry(
      mediaDeliveryRegistryRecordId,
      new Date(Date.now() - 1_000),
    )
    await expect(processMediaDeliveryRegistryRecord(mediaDeliveryRegistryRecordId)).resolves.toBe(
      'completed',
    )
    expect(put).toHaveBeenCalledTimes(3)
    expect(await getTestMediaDeliveryRecord(mediaDeliveryRegistryRecordId)).toMatchObject({
      desired_state: 'withheld',
      state: 'completed',
    })
  })

  it('republishes current post placements after a rolled-back delivery mutation', async () => {
    const user = await createTestUserDirect()
    const [postId, imageId] = await Promise.all([
      insertTestPost({
        title: `delivery recovery ${crypto.randomUUID()}`,
        slug: `delivery-recovery-${crypto.randomUUID()}`,
        createdById: user.id,
        markdown: 'image',
      }),
      insertTestImage(user.id),
    ])
    await insertTestPostImage({ postId, imageId })
    const placement = await getTestPostImagePlacement(postId, imageId)
    if (!placement) throw new Error('post placement disappeared')
    stubPublication()
    const put = vi
      .spyOn(mediaDeliveryRegistryProvider, 'putMediaDeliveryRegistryRecord')
      .mockResolvedValue({ $metadata: {} })
    vi.spyOn(mediaDeliveryRegistryProvider, 'invalidateMediaDeliveryPath').mockResolvedValue({
      $metadata: {},
    })
    const committed = await stageImagePlacementDeliveryRecord({
      placementId: placement.placement_id,
      revision: placement.placement_revision,
      imageId,
      state: 'allow',
    })
    await processMediaDeliveryRegistryRecord(committed.mediaDeliveryRegistryRecordId)
    {
      await using transaction = await beginTransaction()
      await prepublishImagePlacementDenial(
        {
          placementId: placement.placement_id,
          revision: placement.placement_revision,
          imageId,
        },
        { query: transaction },
      )
    }
    await expect(
      getTestDeliveryRepairMarker(committed.mediaDeliveryRegistryRecordId),
    ).resolves.toEqual(expect.any(String))
    put.mockClear()
    await repairFailedImageDeliveryMutation({ postIds: [postId], imageIds: [imageId] }, [
      committed.mediaDeliveryRegistryRecordId,
    ])
    expect(put).toHaveBeenCalledTimes(1)
    const deliveryKey = getImagePlacementDeliveryKey({
      placementId: placement.placement_id,
      revision: placement.placement_revision,
      imageId,
    })
    expect(await getTestMediaDeliveryRecord(committed.mediaDeliveryRegistryRecordId)).toMatchObject(
      {
        desired_state: 'allow',
        state: 'completed',
      },
    )
    await expect(
      getTestDeliveryRepairMarker(committed.mediaDeliveryRegistryRecordId),
    ).resolves.toBeNull()
    expect(put).toHaveBeenLastCalledWith({
      deliveryKey,
      state: 'allow',
      generation: expect.stringMatching(/^\d+$/),
      s3Key: expect.stringMatching(/^[0-9a-f]{64}-[0-9a-f-]+$/),
    })
    expect(BigInt(put.mock.calls.at(-1)![0].generation)).toBeGreaterThan(
      BigInt(committed.generation),
    )
  })

  it('allocates a later generation after a rolled-back denial staging transaction', async () => {
    const user = await createTestUserDirect()
    const imageId = await insertTestImage(user.id)
    await setTestUserProfileImage(user.id, imageId)
    const [placement] = await getTestImageSurfacePlacements({ userId: user.id })
    if (!placement) throw new Error('surface placement was not created')
    const input = {
      placementId: placement.placement_id,
      revision: placement.placement_revision,
      imageId,
    }
    const initial = await stageImagePlacementDeliveryRecord({ ...input, state: 'allow' })
    let rolledBackGeneration: string
    {
      await using transaction = await beginTransaction()
      const staged = await stageImagePlacementDeliveryRecord(
        { ...input, state: 'withheld' },
        { query: transaction },
      )
      rolledBackGeneration = staged.generation
    }
    const repaired = await stageImagePlacementDeliveryRecord({ ...input, state: 'withheld' })

    expect(BigInt(rolledBackGeneration!)).toBeGreaterThan(BigInt(initial.generation))
    expect(BigInt(repaired.generation)).toBeGreaterThan(BigInt(rolledBackGeneration!))
  })

  it('replaces an allow staged from a retired surface tuple with a newer withheld generation', async () => {
    const user = await createTestUserDirect()
    const imageId = await insertTestImage(user.id)
    await setTestUserProfileImage(user.id, imageId)
    const [placement] = await getTestImageSurfacePlacements({ userId: user.id })
    if (!placement) throw new Error('surface placement was not created')
    stubPublication()
    const put = vi
      .spyOn(mediaDeliveryRegistryProvider, 'putMediaDeliveryRegistryRecord')
      .mockResolvedValue({ $metadata: {} })
    vi.spyOn(mediaDeliveryRegistryProvider, 'invalidateMediaDeliveryPath').mockResolvedValue({
      $metadata: {},
    })
    const deliveryKey = getImagePlacementDeliveryKey({
      placementId: placement.placement_id,
      revision: placement.placement_revision,
      imageId,
    })
    const { mediaDeliveryRegistryRecordId } = await stageImagePlacementDeliveryRecord({
      placementId: placement.placement_id,
      revision: placement.placement_revision,
      imageId,
      state: 'allow',
    })
    await using transaction = await beginTransaction()
    await syncImageSurfacePlacement(
      { surfaceKind: 'user-profile-image', userId: user.id },
      null,
      null,
      transaction,
    )
    await transaction.commit()
    // A stale reconciliation snapshot can attempt this upsert after retirement committed.
    await stageImagePlacementDeliveryRecord({
      placementId: placement.placement_id,
      revision: placement.placement_revision,
      imageId,
      state: 'allow',
    })

    await expect(processMediaDeliveryRegistryRecord(mediaDeliveryRegistryRecordId)).resolves.toBe(
      'completed',
    )
    expect(put).toHaveBeenLastCalledWith({
      deliveryKey,
      state: 'withheld',
      generation: expect.stringMatching(/^\d+$/),
      s3Key: expect.stringMatching(/^[0-9a-f]{64}-[0-9a-f-]+$/),
    })
    expect(await getTestMediaDeliveryRecord(mediaDeliveryRegistryRecordId)).toMatchObject({
      desired_state: 'withheld',
      state: 'completed',
    })
  })
})

function stubPublication(): void {
  vi.stubEnv('MEDIA_DELIVERY_REGISTRY_PUBLICATION_ENABLED', 'true')
  vi.stubEnv('MEDIA_DELIVERY_REGISTRY_TABLE', 'test-delivery-registry')
  vi.stubEnv('MEDIA_DELIVERY_REGISTRY_REGION', 'us-east-1')
  vi.stubEnv('MEDIA_DELIVERY_CLOUDFRONT_DISTRIBUTION_ID', 'test-distribution')
}
