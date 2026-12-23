import { randomUUID } from 'node:crypto'
import { DelayedError } from 'glide-mq'
import { describe, expect, it, vi } from 'vitest'
import type {
  DeliverActivityData,
  DistributeActivityData,
  RecoverDistributionsData,
} from '@queues/background/enqueues/activitypub-domain'
import {
  getPostActivityType,
  getPostPublication,
  syncPostPublication,
} from '@services/activitypub-delivery'
import { stubActivityPubSocketForTest } from '@voucha/test-helpers/activitypub-outbound-fixtures'
import {
  createPublishingMember,
  followFromRemoteServer,
  insertPublishablePost,
  insertStalledTestPublication,
  setTestPostReview,
} from '@voucha/test-helpers/activitypub-publishing-fixtures'
import { readAllQueueJobs } from '@voucha/test-helpers/queue-jobs'
import { backgroundQueue } from '@voucha/test-helpers/shared-background-queue'
import {
  processDeliverActivityJob,
  processDistributeActivityJob,
  processRecoverDistributionsJob,
} from '../processors.mts'

function pagedJob<TData>(name: string, data: TData) {
  return {
    id: randomUUID(),
    name,
    data,
    updateData: vi.fn<(next: TData) => Promise<void>>(async () => undefined),
    moveToDelayed: vi.fn<() => Promise<never>>(async () => {
      throw new Error('Unexpected deferral')
    }),
  }
}

async function queuedFor(postId: string, name: string) {
  const jobs = await readAllQueueJobs(backgroundQueue)
  return jobs.filter(
    job => job.name === name && (job.data as { postId?: string }).postId === postId,
  )
}

describe('ActivityPub delivery jobs', () => {
  it('keeps the delivery of a post that went to review, then sends it once approved', async () => {
    const captured = stubActivityPubSocketForTest()
    const member = await createPublishingMember()
    const follower = await followFromRemoteServer(member.id)
    const postId = await insertPublishablePost(member.id)
    const publication = (await syncPostPublication(postId))!
    const deliver = (timestamp: number) => {
      const moveToDelayed = vi.fn<(at: number) => Promise<never>>(async at => {
        throw new DelayedError(at)
      })
      const data: DeliverActivityData = {
        activityId: publication.activity_id,
        activityType: 'Create',
        sourceUserId: member.id,
        inboxUrl: follower.inbox_url,
        postId,
      }
      return {
        moveToDelayed,
        outcome: processDeliverActivityJob({ data, timestamp, moveToDelayed }),
      }
    }
    await setTestPostReview(postId, 'in_review')

    const held = deliver(Date.now())
    await expect(held.outcome).rejects.toBeInstanceOf(DelayedError)
    expect(held.moveToDelayed.mock.calls[0]![0]).toBeGreaterThan(Date.now())
    const abandoned = deliver(Date.now() - 31 * 86_400_000)
    await expect(abandoned.outcome).resolves.toMatchObject({ delivered: false })
    expect(captured).toEqual([])

    await setTestPostReview(postId, 'approved')
    await expect(deliver(Date.now()).outcome).resolves.toEqual({ delivered: true })
    expect(captured).toHaveLength(1)
  })
})

describe('ActivityPub publishing jobs', () => {
  it('restarts a stalled fan-out, then sends the edit made meanwhile', async () => {
    const member = await createPublishingMember()
    const follower = await followFromRemoteServer(member.id)
    const before = await insertPublishablePost(member.id)
    const postId = await insertPublishablePost(member.id)
    const activityId = await insertStalledTestPublication(postId, member.id)

    await processRecoverDistributionsJob(
      pagedJob<RecoverDistributionsData>('activitypub.recoverDistributions', {
        source: 'posts',
        cursor: before,
      }),
    )
    const [restarted] = await queuedFor(postId, 'activitypub.distributeActivity')
    expect(restarted?.data).toMatchObject({ kind: 'post', postId, activityId })

    await processDistributeActivityJob(
      pagedJob('activitypub.distributeActivity', restarted!.data as DistributeActivityData),
    )
    const deliveries = await queuedFor(postId, 'activitypub.deliverActivity')
    expect(deliveries.map(job => job.data)).toEqual([
      expect.objectContaining({ activityType: 'Create', inboxUrl: follower.inbox_url }),
    ])
    // The fixture holds older text than the post, as after an edit during the fan-out.
    const publication = (await getPostPublication(postId))!
    expect(publication.activity_id).not.toBe(activityId)
    expect(getPostActivityType(publication)).toBe('Update')
  })
})
