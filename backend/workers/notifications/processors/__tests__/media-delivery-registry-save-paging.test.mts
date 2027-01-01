import { describe, expect, it } from 'vitest'
import '../../../../services/images/index.mts'
import { background } from '@queues/background/queues'
import type { SyncMediaDeliveryRegistryImageData } from '@queues/notifications/enqueues'
import {
  createTestUser,
  getTestImageSurfacePlacements,
  insertTestImage,
  readAllQueueJobs,
} from '@voucha/test-helpers'
import { getTestMediaDeliveryRegistryRecordId } from '@voucha/test-helpers/entities/image-surface-placements'
import { updateProfileImageId } from '../../../../services/my/identity.mts'
import { createProfileLink } from '../../../../services/my/profile-links.mts'
import { processSyncMediaDeliveryRegistryImage } from '../media-delivery-registry.mts'

const SYNC_JOB = 'notifications.processSyncMediaDeliveryRegistryImage'
const APPLY_JOB = 'notifications.processApplyMediaDeliveryRegistryRecord'

describe('per-image media delivery publish paging', () => {
  it('continues past the first page for an image used in more than one place', async () => {
    const user = await createTestUser()
    const imageId = await insertTestImage(user.id)
    await updateProfileImageId(user.id, imageId)
    await createProfileLink(user.id, {
      link_type: 'github',
      handle: `h-${crypto.randomUUID().slice(0, 8)}`,
      image_id: imageId,
    })
    const placements = await getTestImageSurfacePlacements({ imageId })
    const recordIds = await Promise.all(
      placements.map(placement =>
        getTestMediaDeliveryRegistryRecordId({
          placementId: placement.placement_id,
          revision: placement.placement_revision,
          imageId,
        }),
      ),
    )
    expect(recordIds).toHaveLength(2)

    const continuations = async () =>
      (await readAllQueueJobs(background))
        .filter(job => job.name === SYNC_JOB)
        .map(job => job.data as SyncMediaDeliveryRegistryImageData)
        .filter(data => data.imageId === imageId && (data.after || data.afterRecordId))
    const appliedIds = async () =>
      (await readAllQueueJobs(background))
        .filter(job => job.name === APPLY_JOB)
        .map(
          job =>
            (job.data as { mediaDeliveryRegistryRecordId: string }).mediaDeliveryRegistryRecordId,
        )
        .filter(id => recordIds.includes(id))

    await processSyncMediaDeliveryRegistryImage({ imageId }, 1, 1)
    const [staging, ...others] = await continuations()
    expect(others).toEqual([])
    expect(staging).toMatchObject({ scanBefore: expect.any(String), after: expect.any(Object) })
    // Records are applied only after the last staging page.
    expect(await appliedIds()).toEqual([])

    await processSyncMediaDeliveryRegistryImage(staging!, 1, 1)
    const applying = (await continuations()).find(data => data.afterRecordId)
    expect(await appliedIds()).toEqual([applying?.afterRecordId])

    await processSyncMediaDeliveryRegistryImage(applying!, 1, 1)
    const applied = await appliedIds()
    expect(applied).toHaveLength(2)
    expect(new Set(applied)).toEqual(new Set(recordIds))
    // The last page queues no further work.
    expect(await continuations()).toHaveLength(2)
  })
})
