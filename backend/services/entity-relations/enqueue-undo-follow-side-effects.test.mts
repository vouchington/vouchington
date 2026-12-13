import { trackBulkEnqueues } from '@voucha/test-helpers/services/entity-relations/bulk-enqueues'
import { randomUUID } from 'node:crypto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { readAllQueueJobs } from '@voucha/test-helpers'
import {
  backgroundQueue as activitypub,
  backgroundQueue as blueskyFollowPropagation,
} from '@voucha/test-helpers/shared-background-queue'
import type { DistributeActivityData } from '@queues/activitypub/enqueues/delivery'
import type { ReconcileFollowData } from '@queues/bluesky-follow-propagation/enqueues'
import { getEntityRelationMetadataOrThrow } from './metadata.mts'
import {
  enqueueUndoFollowSideEffects,
  type DeletedFollowPair,
} from './enqueue-undo-follow-side-effects.mts'

const followRelation = getEntityRelationMetadataOrThrow({
  subjectType: 'user',
  predicate: 'follow',
  objectType: 'user',
})
const muteRelation = getEntityRelationMetadataOrThrow({
  subjectType: 'user',
  predicate: 'mute',
  objectType: 'user',
})
// The Bluesky reconcile jobs share the background queue with every other domain: read only the jobs
// of this file's own follower, and remove only the jobs its enqueues created.
const RECONCILE_FOLLOW = 'bluesky-follow-propagation.reconcileFollow'

const deletedPair: DeletedFollowPair = {
  subjectId: randomUUID(),
  objectId: randomUUID(),
  activityPubUndoIdentity: {
    originalActivityId: randomUUID(),
    undoActivityId: randomUUID(),
  },
}

describe('enqueueUndoFollowSideEffects', () => {
  let enqueues: ReturnType<typeof trackBulkEnqueues>

  beforeEach(() => {
    vi.restoreAllMocks()
    enqueues = trackBulkEnqueues()
  })

  afterEach(async () => {
    await enqueues.remove('activitypub.distributeActivity')
    await enqueues.remove(RECONCILE_FOLLOW)
    vi.restoreAllMocks()
  })

  it('does not enqueue for another relation', async () => {
    await enqueueUndoFollowSideEffects(muteRelation, [deletedPair])
    await enqueues.settle()

    expect(await ownedActivityJobs()).toEqual([])
    expect(await ownedReconcileJobs()).toEqual([])
  })

  it('does not enqueue for an empty Follow deletion result', async () => {
    await enqueueUndoFollowSideEffects(followRelation, [])
    await enqueues.settle()

    expect(await ownedActivityJobs()).toEqual([])
    expect(await ownedReconcileJobs()).toEqual([])
  })

  it('enqueues matching ActivityPub UndoFollow and Bluesky reconciliation jobs', async () => {
    await enqueueUndoFollowSideEffects(followRelation, [deletedPair])
    await enqueues.settle()

    const activityPubJobs = await ownedActivityJobs()
    expect(activityPubJobs).toHaveLength(1)
    expect(activityPubJobs[0]?.name).toBe('activitypub.distributeActivity')
    expect(activityPubJobs[0]?.data as DistributeActivityData).toEqual({
      activityId: deletedPair.activityPubUndoIdentity.undoActivityId,
      activityType: 'UndoFollow',
      originalActivityId: deletedPair.activityPubUndoIdentity.originalActivityId,
      sourceUserId: deletedPair.subjectId,
      targetUserId: deletedPair.objectId,
    })

    const blueskyJobs = await ownedReconcileJobs()
    expect(blueskyJobs).toHaveLength(1)
    expect(blueskyJobs[0]?.name).toBe(RECONCILE_FOLLOW)
    expect(blueskyJobs[0]?.data as ReconcileFollowData).toEqual({
      followerUserId: deletedPair.subjectId,
      followeeUserId: deletedPair.objectId,
    })
  })
})

async function ownedReconcileJobs(followerUserId = deletedPair.subjectId) {
  return (await readAllQueueJobs(blueskyFollowPropagation)).filter(
    job =>
      job.name === RECONCILE_FOLLOW &&
      (job.data as ReconcileFollowData).followerUserId === followerUserId,
  )
}

async function ownedActivityJobs(sourceUserId = deletedPair.subjectId) {
  return (await readAllQueueJobs(activitypub)).filter(
    job => (job.data as DistributeActivityData).sourceUserId === sourceUserId,
  )
}
