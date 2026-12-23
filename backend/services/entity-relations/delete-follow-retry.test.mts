import { trackBulkEnqueues } from '@voucha/test-helpers/services/entity-relations/bulk-enqueues'
import { afterEach, describe, it, expect, beforeAll, beforeEach, vi } from 'vitest'
import { upsertEntityRelation } from './upsert.mts'
import { softDeleteEntityRelation } from './delete.mts'
import { entityRelationMetadatum, type EntityRelationMetadata } from './metadata.mts'
import { createTestUser, readAllQueueJobs } from '@voucha/test-helpers'
import { backgroundQueue as blueskyFollowPropagation } from '@voucha/test-helpers/shared-background-queue'
import type { ReconcileFollowData } from '@queues/bluesky-follow-propagation/enqueues'
import type { PrivateUser } from '@voucha/types/entities/user'

// An idempotent unfollow retry (or an unfollow/block on a relation that was never active) must not
// enqueue a Bluesky reconcile: the UPDATE affects zero rows in that case, so delete.mts gates the
// enqueue on the rows it RETURNs instead of the raw `objects` param.
describe('softDeleteEntityRelation follow-unfollow retry idempotency', () => {
  let userFollowUserMetadata: EntityRelationMetadata

  beforeAll(() => {
    userFollowUserMetadata = entityRelationMetadatum.find(
      m => m.subject_type === 'user' && m.object_type === 'user' && m.predicate === 'follow',
    )!
  })

  let enqueues: ReturnType<typeof trackBulkEnqueues>

  beforeEach(() => {
    vi.restoreAllMocks()
    enqueues = trackBulkEnqueues()
  })

  afterEach(async () => {
    await enqueues.remove('bluesky-follow-propagation.reconcileFollow')
    vi.restoreAllMocks()
  })

  async function reconcileCount(followerUserId: string, followeeUserId: string): Promise<number> {
    await enqueues.settle()
    return (await readAllQueueJobs(blueskyFollowPropagation)).filter(job => {
      if (job.name !== 'bluesky-follow-propagation.reconcileFollow') return false
      const data = job.data as ReconcileFollowData
      return data.followerUserId === followerUserId && data.followeeUserId === followeeUserId
    }).length
  }

  it('does not enqueue a reconcile when unfollowing a relation that was never active', async () => {
    const follower: PrivateUser = await createTestUser()
    const followee = await createTestUser()

    await softDeleteEntityRelation(follower, userFollowUserMetadata, follower, [followee])

    expect(await reconcileCount(follower.id, followee.id)).toBe(0)
  })

  it('enqueues a reconcile for a deleted follow and none for an identical retry', async () => {
    const follower: PrivateUser = await createTestUser()
    const followee = await createTestUser()
    await upsertEntityRelation(follower, userFollowUserMetadata, follower, [followee])
    await enqueues.settle()
    await enqueues.remove('bluesky-follow-propagation.reconcileFollow')

    await softDeleteEntityRelation(follower, userFollowUserMetadata, follower, [followee])
    expect(await reconcileCount(follower.id, followee.id)).toBe(1)
    await enqueues.remove('bluesky-follow-propagation.reconcileFollow')

    await softDeleteEntityRelation(follower, userFollowUserMetadata, follower, [followee])
    expect(await reconcileCount(follower.id, followee.id)).toBe(0)
  })
})
