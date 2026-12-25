import { randomUUID } from 'node:crypto'
import { describe, expect, it, vi } from 'vitest'
import type {
  DistributeActivityData,
  RecoverDistributionsData,
} from '@queues/background/enqueues/activitypub-domain'
import {
  getPostActivityType,
  getPostPublication,
  syncPostPublication,
} from '@services/activitypub-delivery'
import {
  createPublishingMember,
  followFromRemoteServer,
  followFromSharedInbox,
  insertPublishablePost,
  insertStalledTestPublication,
} from '@voucha/test-helpers/activitypub-publishing-fixtures'
import { readAllQueueJobs } from '@voucha/test-helpers/queue-jobs'
import { backgroundQueue } from '@voucha/test-helpers/shared-background-queue'
import { processDistributeActivityJob, processRecoverDistributionsJob } from '../processors.mts'
import { distributeActivityPage } from '../processors/publishing.mts'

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

describe('publishing to a server with a shared inbox', () => {
  it('enqueues a post once for a server whose followers fall on two pages', async () => {
    const member = await createPublishingMember()
    const sharedInbox = `https://${randomUUID()}.example/inbox`
    for (const _ of [1, 2]) await followFromSharedInbox(member.id, sharedInbox, 10)
    const postId = await insertPublishablePost(member.id)
    const publication = (await syncPostPublication(postId))!
    const start = { kind: 'post' as const, postId, activityId: publication.activity_id }

    const first = await distributeActivityPage(start, 1)
    expect(first.result).toEqual({ enqueued: 1 })
    const second = await distributeActivityPage(first.next!, 1)
    expect(second).toEqual({ result: { enqueued: 0 } })
  })

  it('does not rely on a follow that may have landed behind the cursor', async () => {
    const member = await createPublishingMember()
    const sharedInbox = `https://${randomUUID()}.example/inbox`
    for (const _ of [1, 2]) await followFromSharedInbox(member.id, sharedInbox, 0)
    const postId = await insertPublishablePost(member.id)
    const publication = (await syncPostPublication(postId))!
    const start = { kind: 'post' as const, postId, activityId: publication.activity_id }

    const first = await distributeActivityPage(start, 1)
    expect((await distributeActivityPage(first.next!, 1)).result).toEqual({ enqueued: 1 })
  })
})
