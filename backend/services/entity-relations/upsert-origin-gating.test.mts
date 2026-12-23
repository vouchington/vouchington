import { trackBulkEnqueues } from '@voucha/test-helpers/services/entity-relations/bulk-enqueues'
import { afterEach, describe, it, expect, beforeAll, beforeEach, vi } from 'vitest'
import { upsertEntityRelation } from './upsert.mts'
import { entityRelationMetadatum, type EntityRelationMetadata } from './metadata.mts'
import { createTestUser, readAllQueueJobs } from '@voucha/test-helpers'
import { background } from '@queues/background/queues'
import { backgroundQueue as blueskyFollowPropagation } from '@voucha/test-helpers/shared-background-queue'
import type { ReconcileFollowData } from '@queues/bluesky-follow-propagation/enqueues'
import type { PrivateUser } from '@voucha/types/entities/user'

// Phase C3 loop prevention: a write tagged origin: 'remote' (e.g. from C2's inbound ActivityPub
// receiver) must not re-trigger outbound-destined side effects, or a Follow delivered from a
// remote server could bounce back out as a notification-triggering local write forever.
describe('upsertEntityRelation origin gating (Phase C3 loop prevention)', () => {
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
    // Notifications and Bluesky propagation share the background queue, so one spy sees both.
    enqueues = trackBulkEnqueues()
  })

  afterEach(async () => {
    await enqueues.remove('bluesky-follow-propagation.reconcileFollow')
    vi.restoreAllMocks()
  })

  function hasFollowJobFor(
    jobs: Awaited<ReturnType<typeof background.getJobs>>,
    followeeId: string,
  ): boolean {
    return jobs.some(
      job =>
        job.name === 'notifications.processFollowNotification' &&
        (job.data as { followeeId: string }).followeeId === followeeId,
    )
  }

  it('does not enqueue a follow notification for a remote-origin follow write', async () => {
    const followee = await createTestUser()

    await upsertEntityRelation(follower, userFollowUserMetadata, follower, [followee], {
      origin: 'remote',
    })

    await enqueues.settle()
    const jobs = await readAllQueueJobs(background)
    expect(hasFollowJobFor(jobs, followee.id)).toBe(false)
  })

  it('enqueues a follow notification for a local-origin follow write (control)', async () => {
    const followee = await createTestUser()

    await upsertEntityRelation(follower, userFollowUserMetadata, follower, [followee])

    await enqueues.settle()
    const jobs = await readAllQueueJobs(background)
    expect(hasFollowJobFor(jobs, followee.id)).toBe(true)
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
  // the notification hook above.
  it('does not enqueue a bluesky follow reconcile for a remote-origin follow write', async () => {
    const followee = await createTestUser()

    await upsertEntityRelation(follower, userFollowUserMetadata, follower, [followee], {
      origin: 'remote',
    })

    await enqueues.settle()
    const jobs = await readAllQueueJobs(blueskyFollowPropagation)
    expect(hasBlueskyReconcileJobFor(jobs, followee.id)).toBe(false)
  })

  it('enqueues a bluesky follow reconcile for a local-origin follow write (control)', async () => {
    const followee = await createTestUser()

    await upsertEntityRelation(follower, userFollowUserMetadata, follower, [followee])

    await enqueues.settle()
    const jobs = await readAllQueueJobs(blueskyFollowPropagation)
    expect(hasBlueskyReconcileJobFor(jobs, followee.id)).toBe(true)
  })
})
