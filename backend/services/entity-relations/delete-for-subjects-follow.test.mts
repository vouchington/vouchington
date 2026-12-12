import { afterEach, describe, it, expect, beforeAll, beforeEach, vi } from 'vitest'
import { upsertEntityRelationsForSubjects } from './upsert-for-subjects.mts'
import { softDeleteEntityRelationsForSubjects } from './delete.mts'
import { entityRelationMetadatum, type EntityRelationMetadata } from './metadata.mts'
import {
  createTestUser,
  insertTestLocalFollow,
  readAllQueueJobs,
  removeEnqueuedJobs,
} from '@voucha/test-helpers'
import {
  backgroundQueue as activitypub,
  backgroundQueue as blueskyFollowPropagation,
} from '@voucha/test-helpers/shared-background-queue'
import type { DistributeActivityData } from '@queues/activitypub/enqueues/delivery'
import type { ReconcileFollowData } from '@queues/bluesky-follow-propagation/enqueues'
import type { PrivateUser } from '@voucha/types/entities/user'

// Self-review finding #10 (issue #7911 item 8): softDeleteEntityRelationsForSubjects — the bulk
// counterpart to softDeleteEntityRelation exercised by delete-follow-retry.test.mts and
// delete-origin-gating.test.mts — previously skipped the outbound UndoFollow dispatch and Bluesky
// follow-propagation reconcile entirely. These tests prove the bulk path now emits the same side
// effects as the singular path for every relation it actually deletes.
describe('softDeleteEntityRelationsForSubjects follow federation + Bluesky propagation', () => {
  let userFollowUserMetadata: EntityRelationMetadata

  beforeAll(() => {
    userFollowUserMetadata = entityRelationMetadatum.find(
      m => m.subject_type === 'user' && m.object_type === 'user' && m.predicate === 'follow',
    )!
  })

  const pendingEnqueues: Promise<unknown>[] = []

  beforeEach(async () => {
    pendingEnqueues.length = 0
    vi.restoreAllMocks()
    trackBulkEnqueue(activitypub, pendingEnqueues)
  })

  afterEach(async () => {
    await removeEnqueuedJobs(pendingEnqueues, 'activitypub.distributeActivity')
    await removeBlueskyReconcileJobs(pendingEnqueues)
    vi.restoreAllMocks()
  })

  function undoFollowPairs(jobs: { name: string; data: unknown }[]): Set<string> {
    return new Set(
      jobs
        .filter(job => job.name === 'activitypub.distributeActivity')
        .map(
          job =>
            job.data as Extract<DistributeActivityData, { activityType: 'Follow' | 'UndoFollow' }>,
        )
        .filter(data => data.activityType === 'UndoFollow')
        .map(data => `${data.sourceUserId}__${data.targetUserId}`),
    )
  }

  function reconcilePairs(jobs: { name: string; data: unknown }[]): Set<string> {
    return new Set(
      jobs
        .filter(job => job.name === 'bluesky-follow-propagation.reconcileFollow')
        .map(job => job.data as ReconcileFollowData)
        .map(data => `${data.followerUserId}__${data.followeeUserId}`),
    )
  }

  it('dispatches UndoFollow + Bluesky reconcile for every subject actually unfollowed by the bulk call', async () => {
    const followee = await createTestUser()
    const followerA: PrivateUser = await createTestUser()
    const followerB: PrivateUser = await createTestUser()
    const neverFollowed: PrivateUser = await createTestUser()

    await upsertEntityRelationsForSubjects(
      followee,
      userFollowUserMetadata,
      [followerA, followerB],
      followee,
    )
    await settleEnqueues(pendingEnqueues)
    await removeBlueskyReconcileJobs(pendingEnqueues)

    // Includes a subject that was never following `followee` — the RETURNING-gated filter must
    // skip it, not emit a spurious UndoFollow/reconcile for a relation that never existed.
    await softDeleteEntityRelationsForSubjects(
      followee,
      userFollowUserMetadata,
      [followerA, followerB, neverFollowed],
      followee,
    )
    await settleEnqueues(pendingEnqueues)
    const apJobs = await activityJobsFor(followee.id, [
      followerA.id,
      followerB.id,
      neverFollowed.id,
    ])
    expect(undoFollowPairs(apJobs)).toEqual(
      new Set([`${followerA.id}__${followee.id}`, `${followerB.id}__${followee.id}`]),
    )

    const blueskyJobs = await readAllQueueJobs(blueskyFollowPropagation)
    expect(reconcilePairs(blueskyJobs)).toEqual(
      new Set([`${followerA.id}__${followee.id}`, `${followerB.id}__${followee.id}`]),
    )
  })

  it('does not re-dispatch UndoFollow/reconcile when retrying an already-inactive bulk unfollow', async () => {
    const followee = await createTestUser()
    const follower: PrivateUser = await createTestUser()

    await upsertEntityRelationsForSubjects(followee, userFollowUserMetadata, [follower], followee)
    await softDeleteEntityRelationsForSubjects(
      followee,
      userFollowUserMetadata,
      [follower],
      followee,
    )
    await settleEnqueues(pendingEnqueues)
    const priorActivityJobIds = new Set((await readAllQueueJobs(activitypub)).map(job => job.id))
    await removeBlueskyReconcileJobs(pendingEnqueues)

    // Retry the identical bulk unfollow while the relation is already inactive.
    await softDeleteEntityRelationsForSubjects(
      followee,
      userFollowUserMetadata,
      [follower],
      followee,
    )

    await settleEnqueues(pendingEnqueues)
    const apJobs = (await readAllQueueJobs(activitypub)).filter(
      job => !priorActivityJobIds.has(job.id),
    )
    expect(undoFollowPairs(apJobs).has(`${follower.id}__${followee.id}`)).toBe(false)

    const blueskyJobs = await readAllQueueJobs(blueskyFollowPropagation)
    expect(reconcilePairs(blueskyJobs).has(`${follower.id}__${followee.id}`)).toBe(false)
  })

  it('does not dispatch UndoFollow/reconcile for a remote-origin bulk unfollow delete', async () => {
    const followee = await createTestUser()
    const follower: PrivateUser = await createTestUser()

    await upsertEntityRelationsForSubjects(followee, userFollowUserMetadata, [follower], followee)
    await settleEnqueues(pendingEnqueues)
    await removeBlueskyReconcileJobs(pendingEnqueues)

    await softDeleteEntityRelationsForSubjects(
      followee,
      userFollowUserMetadata,
      [follower],
      followee,
      {
        origin: 'remote',
      },
    )

    await settleEnqueues(pendingEnqueues)
    const apJobs = await activityJobsFor(followee.id, [follower.id])
    expect(undoFollowPairs(apJobs).has(`${follower.id}__${followee.id}`)).toBe(false)

    const blueskyJobs = await readAllQueueJobs(blueskyFollowPropagation)
    expect(reconcilePairs(blueskyJobs).has(`${follower.id}__${followee.id}`)).toBe(false)
  })

  it('reconciles Bluesky and emits UndoFollow for both default and upserted Follow ids', async () => {
    const followee = await createTestUser()
    const defaultFollower: PrivateUser = await createTestUser()
    const upsertedFollower: PrivateUser = await createTestUser()
    await insertTestLocalFollow(defaultFollower.id, followee.id)
    await upsertEntityRelationsForSubjects(
      followee,
      userFollowUserMetadata,
      [upsertedFollower],
      followee,
    )
    await settleEnqueues(pendingEnqueues)
    await removeBlueskyReconcileJobs(pendingEnqueues)

    await softDeleteEntityRelationsForSubjects(
      followee,
      userFollowUserMetadata,
      [defaultFollower, upsertedFollower],
      followee,
    )

    await settleEnqueues(pendingEnqueues)
    const apJobs = await activityJobsFor(followee.id, [defaultFollower.id, upsertedFollower.id])
    expect(undoFollowPairs(apJobs)).toEqual(
      new Set([`${defaultFollower.id}__${followee.id}`, `${upsertedFollower.id}__${followee.id}`]),
    )

    const blueskyJobs = await readAllQueueJobs(blueskyFollowPropagation)
    expect(reconcilePairs(blueskyJobs)).toEqual(
      new Set([`${defaultFollower.id}__${followee.id}`, `${upsertedFollower.id}__${followee.id}`]),
    )
  })
})

async function activityJobsFor(followeeId: string, followerIds: string[]) {
  const followers = new Set(followerIds)
  return (await readAllQueueJobs(activitypub)).filter(job => {
    if (job.name !== 'activitypub.distributeActivity') return false
    const data = job.data as Extract<
      DistributeActivityData,
      { activityType: 'Follow' | 'UndoFollow' }
    >
    return followers.has(data.sourceUserId) && data.targetUserId === followeeId
  })
}

// The Bluesky reconcile jobs share the background queue with every other domain, so a test removes
// only the jobs its own enqueues created instead of emptying the queue.
async function removeBlueskyReconcileJobs(pending: Promise<unknown>[]): Promise<void> {
  await removeEnqueuedJobs(pending, 'bluesky-follow-propagation.reconcileFollow')
}

function trackBulkEnqueue(
  queue: { addBulk: (jobs: { name: string; data: unknown }[]) => Promise<unknown> },
  pending: Promise<unknown>[],
): void {
  const addBulk = queue.addBulk
  vi.spyOn(queue, 'addBulk').mockImplementation(jobs => {
    const enqueued = addBulk.call(queue, jobs)
    pending.push(enqueued)
    return enqueued
  })
}

async function settleEnqueues(pending: Promise<unknown>[]): Promise<void> {
  await Promise.all(pending)
}
