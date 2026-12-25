import { describe, expect, it } from 'vitest'
import { withCommittedPostgresTransactionForTest } from '@voucha/test-helpers/postgres-transaction'
import { observeTestPostgresQueryPools } from '@voucha/test-helpers/postgres-query-pool-observer'
import { captureScopedTestQueries } from '@voucha/test-helpers/query-capture'
import { fillValkeyCache } from '@voucha/test-helpers/valkey-cache-fill'
import { caches } from '@services/entity-cache/caches'
import {
  insertTestProfileLink,
  setTestProfileLinkImage,
} from '@voucha/test-helpers/entities/profile-links'
import {
  completeTestMediaDeliveryRecord,
  createTestUser,
  createTestUserDirect,
  getTestImageSurfacePlacements,
  getTestMediaDeliveryRegistryRecordId,
  insertTestImage,
  softDeleteUserAt,
} from '@voucha/test-helpers'
import { stageTestImagePlacementDeliveryRecordsForImageIds } from '@voucha/test-helpers/media-delivery-recovery'
import { syncImageSurfacePlacement } from '@services/media-delivery-safety'
import { admitImagePlacements } from '@services/media-delivery-safety/placement-capacity'
import { stageImagePlacementDeliveryRecord } from '@services/media-delivery-safety/delivery-registry-staging'
import { cleanupSoftDeletedUser } from '@services/data-retention/cleanup-soft-deleted-user'
import { getProfileLinksCached, getProfileLinksCachedBatch } from './profile-links-cached.mts'
import {
  createProfileLink,
  deleteProfileLink,
  listProfileLinks,
  reorderProfileLinks,
  updateProfileLink,
} from './profile-links.mts'

/** Fills the entry, and proves it: the next read issues no statement. */
async function primeCache(userId: string): Promise<void> {
  await fillValkeyCache(caches.profile_links, userId, () => getProfileLinksCached(userId))
  expect(await captureScopedTestQueries(() => getProfileLinksCached(userId))).toEqual([])
}

const names = async (userId: string) => (await getProfileLinksCached(userId)).map(link => link.name)

async function userWithTwoLinks() {
  const user = await createTestUser()
  const first = await insertTestProfileLink(user.id, { name: 'first', sortOrder: 0 })
  const second = await insertTestProfileLink(user.id, { name: 'second', sortOrder: 1 })
  await primeCache(user.id)
  return { user, first, second }
}

describe('getProfileLinksCached', () => {
  it('returns each user the same links as the live read, cold and warm', async () => {
    const [{ user }, empty] = await Promise.all([userWithTwoLinks(), createTestUser()])
    const live = await listProfileLinks(user.id)

    expect(await getProfileLinksCachedBatch([user.id, empty.id])).toEqual([live, []])
    expect(await getProfileLinksCachedBatch([user.id, empty.id])).toEqual([live, []])
  })

  it('shows a created link on the next read', async () => {
    const { user } = await userWithTwoLinks()

    await createProfileLink(user.id, { link_type: 'github', name: 'third', handle: 'third' })

    expect(await names(user.id)).toEqual(['first', 'second', 'third'])
  })

  it('shows an updated link on the next read', async () => {
    const { user, first } = await userWithTwoLinks()

    const { pools } = await observeTestPostgresQueryPools(
      '/* updateProfileLink:existingUrl */',
      () => updateProfileLink(user.id, first, { name: 'renamed' }),
    )

    expect(await names(user.id)).toEqual(['renamed', 'second'])
    expect(pools).toEqual(['write'])
  })

  it('drops a deleted link on the next read', async () => {
    const { user, first } = await userWithTwoLinks()

    await deleteProfileLink(user.id, first)

    expect(await names(user.id)).toEqual(['second'])
  })

  it('shows a new order on the next read', async () => {
    const { user, first, second } = await userWithTwoLinks()

    await reorderProfileLinks(user.id, [second, first])

    expect(await names(user.id)).toEqual(['second', 'first'])
  })

  it('evicts a reorder only after its transaction commits', async () => {
    const { user, first, second } = await userWithTwoLinks()

    await withCommittedPostgresTransactionForTest(async query => {
      await reorderProfileLinks(user.id, [second, first], { query })
      expect(await captureScopedTestQueries(() => getProfileLinksCached(user.id))).toEqual([])
      expect(await names(user.id)).toEqual(['first', 'second'])
    })

    expect(await names(user.id)).toEqual(['second', 'first'])
  })

  it('drops the links of a purged account on the next read', async () => {
    const user = await createTestUserDirect()
    await insertTestProfileLink(user.id, { name: 'purged' })
    const deletedAt = new Date('2001-01-02T00:00:00Z')
    await softDeleteUserAt(user.id, deletedAt)
    await primeCache(user.id)

    await expect(
      cleanupSoftDeletedUser(user.id, new Date('2001-01-03T00:00:00Z'), deletedAt),
    ).resolves.toEqual({ deleted: 1, hasMore: false })

    expect(await getProfileLinksCached(user.id)).toEqual([])
  })

  it('reads an image placement live for a cached link', async () => {
    const user = await createTestUserDirect()
    const imageId = await insertTestImage(user.id)
    const linkId = await insertTestProfileLink(user.id, { name: 'pictured' })
    await withCommittedPostgresTransactionForTest(async transaction => {
      await admitImagePlacements(transaction, [{ imageId }])
      await syncImageSurfacePlacement(
        { surfaceKind: 'user-profile-link-image', userProfileLinkId: linkId },
        imageId,
        user.id,
        transaction,
        { ready: true },
      )
      await setTestProfileLinkImage(linkId, imageId, transaction)
    })
    const [placement] = await getTestImageSurfacePlacements({ imageId })
    const tuple = {
      placementId: placement!.placement_id,
      revision: placement!.placement_revision,
      imageId,
    }
    const advertised = async () => (await getProfileLinksCached(user.id))[0]!.image_placement
    expect(await advertised()).toBeNull()

    await stageTestImagePlacementDeliveryRecordsForImageIds([imageId])
    await completeTestMediaDeliveryRecord((await getTestMediaDeliveryRegistryRecordId(tuple))!)
    expect(await advertised()).toEqual({
      placement_id: tuple.placementId,
      placement_revision: tuple.revision,
      image_id: imageId,
    })

    await stageImagePlacementDeliveryRecord({ ...tuple, state: 'withheld' })
    expect(await advertised()).toBeNull()
  })
})
