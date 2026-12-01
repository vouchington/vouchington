import { afterEach, describe, expect, it, vi } from 'vitest'
import { getImagePlacementDeliveryKey } from '@ts-shared/url-signing'
import {
  beginTransaction,
  createTestUserDirect,
  insertTestImage,
  markImageModerationFlagged,
} from '@voucha/test-helpers'
import { getTestMediaDeliveryRegistryRecordId } from '@voucha/test-helpers/entities/image-surface-placements'
import { insertTestPost } from '@voucha/test-helpers/entities/posts'
import { insertTestPostImage } from '@voucha/test-helpers/entities/images-post-placements'
import { installTestMediaDeliveryEdge } from '@voucha/test-helpers/media-delivery-edge'
import { isTestMediaPlacementRowLocked } from '@voucha/test-helpers/media-delivery-lock-probes'
import { createTestDeliverySurface } from '@voucha/test-helpers/media-delivery-surface'
import { prepublishImageDeliveryDenials } from './delivery-denials.mts'
import { lockImageDeliveryMutation } from './delivery-lock.mts'
import { publishStagedMediaDeliveryRecord } from './delivery-registry-publish.mts'
import { syncImageSurfacePlacement } from './surface-placement-sync.mts'

describe('image delivery mutation lock scopes', () => {
  afterEach(() => {
    vi.restoreAllMocks()
    vi.unstubAllEnvs()
  })

  it('locks the union of post, image, and exact placement matches across both families', async () => {
    const user = await createTestUserDirect()
    const postIds = await Promise.all(
      Array.from({ length: 3 }, () =>
        insertTestPost({
          title: 'Delivery lock scope',
          slug: crypto.randomUUID(),
          createdById: user.id,
          markdown: 'Owned test placement',
        }),
      ),
    )
    const imageIds = await Promise.all(Array.from({ length: 3 }, () => insertTestImage(user.id)))
    const postPlacementIds = await Promise.all(
      postIds.map((postId, index) => insertTestPostImage({ postId, imageId: imageIds[index]! })),
    )
    const surface = await createTestDeliverySurface()
    await using transaction = await beginTransaction()
    await lockImageDeliveryMutation(transaction, {
      postIds: [postIds[0]!],
      imageIds: [surface.tuple.imageId],
      placementIds: [postPlacementIds[0]!, postPlacementIds[1]!],
    })
    const matched = await Promise.all(
      [postPlacementIds[0]!, postPlacementIds[1]!, surface.tuple.placementId].map(
        isTestMediaPlacementRowLocked,
      ),
    )
    expect(matched).toEqual([true, true, true])
    expect(await isTestMediaPlacementRowLocked(postPlacementIds[2]!)).toBe(false)
  })

  it('does not block sibling placements sharing an image when locking by placementId', async () => {
    const user = await createTestUserDirect()
    const sharedImageId = await insertTestImage(user.id)
    const [postA, postB] = await Promise.all([
      insertTestPost({
        title: 'Shared image post A',
        slug: crypto.randomUUID(),
        createdById: user.id,
        markdown: 'Post A',
      }),
      insertTestPost({
        title: 'Shared image post B',
        slug: crypto.randomUUID(),
        createdById: user.id,
        markdown: 'Post B',
      }),
    ])
    const [placementA, placementB] = await Promise.all([
      insertTestPostImage({ postId: postA, imageId: sharedImageId }),
      insertTestPostImage({ postId: postB, imageId: sharedImageId }),
    ])
    await using first = await beginTransaction()
    await using second = await beginTransaction()
    await lockImageDeliveryMutation(first, { placementIds: [placementA] })
    await expect(
      lockImageDeliveryMutation(second, { placementIds: [placementB] }),
    ).resolves.toBeUndefined()
    await second.commit()
    await first.rollback()
  })

  it('serializes overlapping multi-placement locks in opposite input order without deadlock', async () => {
    const [a, b] = await Promise.all([createTestDeliverySurface(), createTestDeliverySurface()])
    const [firstId, secondId] = [a.tuple.placementId, b.tuple.placementId]
    const acquired = Promise.withResolvers<void>()
    const release = Promise.withResolvers<void>()
    const first = (async () => {
      await using tx = await beginTransaction()
      await lockImageDeliveryMutation(tx, { placementIds: [firstId, secondId] })
      acquired.resolve()
      await release.promise
      await tx.commit()
    })()
    await acquired.promise
    const second = (async () => {
      await using tx = await beginTransaction()
      await lockImageDeliveryMutation(tx, { placementIds: [secondId, firstId] })
      await tx.commit()
    })()
    release.resolve()
    await expect(Promise.all([first, second])).resolves.toEqual([undefined, undefined])
  })

  it('prevents a racing allow publication from escaping after a concurrent surface retirement commits', async () => {
    const fixture = await createTestDeliverySurface()
    const edge = installTestMediaDeliveryEdge()
    await using retiring = await beginTransaction()
    await syncImageSurfacePlacement(
      { surfaceKind: 'user-profile-image', userId: fixture.userId },
      null,
      null,
      retiring,
    )
    const publishing = publishStagedMediaDeliveryRecord(fixture.mediaDeliveryRegistryRecordId)
    await retiring.commit()
    await publishing
    expect(edge.records.get(fixture.deliveryKey)?.state).toBe('withheld')
    expect(edge.put.mock.calls.every(([record]) => record.state === 'withheld')).toBe(true)
  })

  it('blocks allow publication for a brand-new placement created concurrently with an image denial and flag', async () => {
    const fixture = await createTestDeliverySurface()
    const secondUser = await createTestUserDirect()
    const edge = installTestMediaDeliveryEdge()
    await publishStagedMediaDeliveryRecord(fixture.mediaDeliveryRegistryRecordId)
    expect(edge.records.get(fixture.deliveryKey)?.state).toBe('allow')

    // Transaction 1 runs denial prepublication for the shared image while Transaction 2
    // concurrently creates a brand-new surface placement for the same image (whose row does not
    // exist yet for FOR UPDATE OF placement). Because new placements only stage a pending record
    // and never publish directly, Transaction 2's staged allow still fails closed at publication.
    await using denial = await beginTransaction()
    await prepublishImageDeliveryDenials(fixture.tuple.imageId, { query: denial })

    await using creator = await beginTransaction()
    const newTuple = await syncImageSurfacePlacement(
      { surfaceKind: 'user-profile-image', userId: secondUser.id },
      fixture.tuple.imageId,
      secondUser.id,
      creator,
    )
    if (!newTuple) throw new Error('Expected new surface placement tuple')
    await creator.commit()

    await denial.commit()
    await markImageModerationFlagged(fixture.tuple.imageId)

    const newRecordId = await getTestMediaDeliveryRegistryRecordId({
      placementId: newTuple.placement_id,
      revision: newTuple.placement_revision,
      imageId: newTuple.image_id,
    })
    if (!newRecordId) throw new Error('Expected staged delivery record for new placement')
    await publishStagedMediaDeliveryRecord(newRecordId)

    const newKey = getImagePlacementDeliveryKey({
      placementId: newTuple.placement_id,
      revision: newTuple.placement_revision,
      imageId: newTuple.image_id,
    })
    expect(edge.records.get(fixture.deliveryKey)?.state).toBe('withheld')
    expect(edge.records.get(newKey)?.state).toBe('withheld')
    expect(
      edge.put.mock.calls
        .filter(([record]) => record.deliveryKey === newKey)
        .every(([record]) => record.state === 'withheld'),
    ).toBe(true)
  })
})
