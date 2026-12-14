import { trackBulkEnqueues } from '@voucha/test-helpers/services/entity-relations/bulk-enqueues'
import { afterEach, describe, it, expect, beforeAll, beforeEach, vi } from 'vitest'
import { upsertEntityRelation } from './upsert.mts'
import { softDeleteEntityRelation } from './delete.mts'
import { entityRelationMetadatum, type EntityRelationMetadata } from './metadata.mts'
import { createTestUser, readAllQueueJobs } from '@voucha/test-helpers'
import {
  backgroundQueue as activitypub,
  backgroundQueue as blueskyFollowPropagation,
} from '@voucha/test-helpers/shared-background-queue'
import type { DistributeActivityData } from '@queues/activitypub/enqueues/delivery'
import type { ReconcileFollowData } from '@queues/bluesky-follow-propagation/enqueues'
import type { PrivateUser } from '@voucha/types/entities/user'

// Phase C3 loop prevention: a delete tagged origin: 'remote' (e.g. an inbound ActivityPub
// Undo(Follow)) must not re-trigger outbound-destined side effects, or an Undo(Follow) delivered
// from a remote server could bounce back out as an outbound Undo(Follow) forever. Mirrors
// upsert-origin-gating.test.mts's pattern for the delete-side (unfollow) emit hook.
describe('softDeleteEntityRelation origin gating (Phase C3 loop prevention)', () => {
  let follower: PrivateUser
  let userFollowUserMetadata: EntityRelationMetadata

  beforeAll(async () => {
    follower = await createTestUser()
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
    await enqueues.remove('activitypub.distributeActivity')
    await enqueues.remove('bluesky-follow-propagation.reconcileFollow')
    vi.restoreAllMocks()
  })

  function hasUndoFollowDistributeJobFor(
    jobs: Awaited<ReturnType<typeof activitypub.getJobs>>,
    targetUserId: string,
  ): boolean {
    return jobs.some(
      job =>
        job.name === 'activitypub.distributeActivity' &&
        (job.data as DistributeActivityData).activityType === 'UndoFollow' &&
        (job.data as Extract<DistributeActivityData, { activityType: 'Follow' | 'UndoFollow' }>)
          .targetUserId === targetUserId,
    )
  }

  it('does not enqueue an outbound UndoFollow distribution for a remote-origin unfollow delete', async () => {
    const followee = await createTestUser()
    await upsertEntityRelation(follower, userFollowUserMetadata, follower, [followee])
    await enqueues.settle()

    await softDeleteEntityRelation(follower, userFollowUserMetadata, follower, [followee], {
      origin: 'remote',
    })

    await enqueues.settle()
    const jobs = await readAllQueueJobs(activitypub)
    expect(hasUndoFollowDistributeJobFor(jobs, followee.id)).toBe(false)
  })

  it('enqueues an outbound UndoFollow distribution for a local-origin unfollow delete (control)', async () => {
    const followee = await createTestUser()
    await upsertEntityRelation(follower, userFollowUserMetadata, follower, [followee])
    await enqueues.settle()

    await softDeleteEntityRelation(follower, userFollowUserMetadata, follower, [followee])

    await enqueues.settle()
    const jobs = await readAllQueueJobs(activitypub)
    expect(hasUndoFollowDistributeJobFor(jobs, followee.id)).toBe(true)
  })

  function hasBlueskyReconcileJobFor(
    jobs: Awaited<ReturnType<typeof blueskyFollowPropagation.getJobs>>,
    followeeUserId: string,
  ): boolean {
    return jobs.some(
      job =>
        job.name === 'bluesky-follow-propagation.reconcileFollow' &&
        (job.data as ReconcileFollowData).followeeUserId === followeeUserId,
    )
  }

  // Phase D3: the bluesky-follow-propagation enqueue rides the same origin !== 'remote' guard as
  // the distributeActivity hook above.
  it('does not enqueue a bluesky follow reconcile for a remote-origin unfollow delete', async () => {
    const followee = await createTestUser()
    await upsertEntityRelation(follower, userFollowUserMetadata, follower, [followee])
    await enqueues.settle()
    await enqueues.remove('bluesky-follow-propagation.reconcileFollow')

    await softDeleteEntityRelation(follower, userFollowUserMetadata, follower, [followee], {
      origin: 'remote',
    })

    await enqueues.settle()
    const jobs = await readAllQueueJobs(blueskyFollowPropagation)
    expect(hasBlueskyReconcileJobFor(jobs, followee.id)).toBe(false)
  })

  it('enqueues a bluesky follow reconcile for a local-origin unfollow delete (control)', async () => {
    const followee = await createTestUser()
    await upsertEntityRelation(follower, userFollowUserMetadata, follower, [followee])
    await enqueues.settle()
    await enqueues.remove('bluesky-follow-propagation.reconcileFollow')

    await softDeleteEntityRelation(follower, userFollowUserMetadata, follower, [followee])

    await enqueues.settle()
    const jobs = await readAllQueueJobs(blueskyFollowPropagation)
    expect(hasBlueskyReconcileJobFor(jobs, followee.id)).toBe(true)
  })
})
