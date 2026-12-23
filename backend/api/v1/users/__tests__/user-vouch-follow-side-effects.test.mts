import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { trackBulkEnqueues } from '@voucha/test-helpers/services/entity-relations/bulk-enqueues'
import { createTestUser, insertTestLocalFollow, readAllQueueJobs } from '@voucha/test-helpers'
import { upsertUserVouchElectionVotes } from '@services/elections-votes/user-vouch'
import { backgroundQueue } from '@voucha/test-helpers/shared-background-queue'
import type { ReconcileFollowData } from '@queues/bluesky-follow-propagation/enqueues'

const RECONCILE_FOLLOW = 'bluesky-follow-propagation.reconcileFollow'

describe('user vouch follow side effects', () => {
  let enqueues: ReturnType<typeof trackBulkEnqueues>

  beforeEach(() => {
    enqueues = trackBulkEnqueues()
  })

  afterEach(async () => {
    await enqueues.remove(RECONCILE_FOLLOW)
    vi.restoreAllMocks()
  })

  it('reconciles Bluesky for the follow deleted by a disavow', async () => {
    const voter = await createTestUser()
    const target = await createTestUser()
    await insertTestLocalFollow(voter.id, target.id)

    await upsertUserVouchElectionVotes(voter.id, [{ entityId: target.id, score: -2 }])
    await enqueues.settle()

    const reconciled = (await readAllQueueJobs(backgroundQueue))
      .filter(job => job.name === RECONCILE_FOLLOW)
      .map(job => job.data as ReconcileFollowData)
      .filter(data => data.followerUserId === voter.id)
    expect(reconciled).toEqual([{ followerUserId: voter.id, followeeUserId: target.id }])
  })
})
