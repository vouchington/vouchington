import { trackBulkEnqueues } from '@voucha/test-helpers/services/entity-relations/bulk-enqueues'
import { afterEach, describe, it, expect, beforeAll, beforeEach, vi } from 'vitest'
import { upsertEntityRelation } from './upsert.mts'
import { entityRelationMetadatum, type EntityRelationMetadata } from './metadata.mts'
import { createTestUser, readAllQueueJobs } from '@voucha/test-helpers'
import { background } from '@queues/background/queues'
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
    enqueues = trackBulkEnqueues()
  })

  afterEach(async () => {
    await enqueues.remove('notifications.processFollowNotification')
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
})
