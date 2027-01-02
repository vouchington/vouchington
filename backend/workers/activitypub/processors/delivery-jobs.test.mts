import { DelayedError } from 'glide-mq'
import { UnrecoverableError } from '@vouchington/queue-errors'
import { describe, expect, it, onTestFinished, vi } from 'vitest'
import { DeliverySigningError, syncPostPublication } from '@services/activitypub-delivery'
import { updateUserFields } from '@services/users'
import { stubActivityPubSocketForTest } from '@voucha/test-helpers/activitypub-outbound-fixtures'
import {
  breakActorKey,
  createPublishingMember,
  followFromRemoteServer,
  insertPublishablePost,
  setTestPostReview,
} from '@voucha/test-helpers/activitypub-publishing-fixtures'
import { readAllQueueJobs } from '@voucha/test-helpers/queue-jobs'
import { backgroundQueue } from '@voucha/test-helpers/shared-background-queue'
import {
  processDeliverActivityJob,
  processHeldDeliveryJob,
  processRetryDeliveryJob,
} from './delivery-jobs.mts'
import { logger } from '@ts-shared/utils/logger'

const HOUR_MS = 60 * 60 * 1000

async function createDelivery() {
  const member = await createPublishingMember()
  const follower = await followFromRemoteServer(member.id)
  const postId = await insertPublishablePost(member.id)
  const publication = (await syncPostPublication(postId))!
  return {
    activityId: publication.activity_id,
    activityType: 'Create' as const,
    sourceUserId: member.id,
    inboxUrl: follower.inbox_url,
    postId,
  }
}

async function queued(name: string, postId: string) {
  const jobs = await readAllQueueJobs(backgroundQueue)
  return jobs.filter(
    job =>
      job.name === `activitypub.${name}` && (job.data as { postId?: string }).postId === postId,
  )
}

describe('ActivityPub delivery jobs', () => {
  it('keeps the delivery of a post that went to review, then sends it once approved', async () => {
    const captured = stubActivityPubSocketForTest()
    const data = await createDelivery()
    await setTestPostReview(data.postId, 'in_review')

    await expect(processDeliverActivityJob({ data })).resolves.toMatchObject({ delivered: false })
    const [held] = await queued('heldDelivery', data.postId)
    expect(held?.data).toEqual(data)
    expect(held?.opts.ordering?.key).toBe(`activitypub:held:${data.postId}`)

    const recheck = (timestamp: number) => {
      const moveToDelayed = vi.fn<(at: number) => Promise<never>>(async at => {
        throw new DelayedError(at)
      })
      return processHeldDeliveryJob({ data, timestamp, moveToDelayed })
    }
    await expect(recheck(Date.now())).rejects.toBeInstanceOf(DelayedError)
    await expect(recheck(Date.now() - 31 * 24 * HOUR_MS)).resolves.toMatchObject({
      delivered: false,
    })
    expect(captured).toEqual([])

    await setTestPostReview(data.postId, 'approved')
    await expect(recheck(Date.now())).resolves.toEqual({ delivered: true })
    expect(captured).toHaveLength(1)
  })

  it.each([
    [503, {}, 60_000],
    [429, { 'Retry-After': '120' }, 120_000],
  ])('hands a %i answer to the lane of that server', async (status, headers, delay) => {
    stubActivityPubSocketForTest(() => new Response(null, { status, headers }))
    const data = await createDelivery()

    await expect(processDeliverActivityJob({ data })).resolves.toEqual({
      delivered: false,
      reason: 'retry-queued',
    })

    const [retry] = await queued('retryDelivery', data.postId)
    expect(retry?.data).toEqual(data)
    expect(retry?.opts.delay).toBe(delay)
    expect(retry?.opts.ordering?.key).toMatch(/^activitypub:retry:[0-9a-f]{32}$/)
  })

  it.each([503, 410])('logs a goodbye answered with %i and queues no retry', async status => {
    const captured = stubActivityPubSocketForTest(() => new Response(null, { status }))
    const log = vi.spyOn(logger, 'info').mockImplementation(() => {})
    onTestFinished(() => log.mockRestore())
    const { activityId, inboxUrl, sourceUserId } = await createDelivery()
    await updateUserFields(sourceUserId, { is_fediverse_federation_enabled: false })

    await expect(
      processDeliverActivityJob({
        data: { activityId, activityType: 'Leave', sourceUserId, inboxUrl },
      }),
    ).resolves.toEqual({ delivered: false, reason: 'server-failed' })

    expect(captured).toHaveLength(1)
    expect(log).toHaveBeenCalledWith('ActivityPub goodbye delivery failed', {
      event: 'activitypub_goodbye_failed',
      host: new URL(inboxUrl).host,
      failure: status,
    })
    const jobs = await readAllQueueJobs(backgroundQueue)
    expect(
      jobs.filter(
        job =>
          job.name === 'activitypub.retryDelivery' &&
          (job.data as { sourceUserId?: string }).sourceUserId === sourceUserId,
      ),
    ).toEqual([])
  })

  it("fails a goodbye job for a fault that is not its server's", async () => {
    const { activityId, sourceUserId } = await createDelivery()

    await expect(
      processDeliverActivityJob({
        data: { activityId, activityType: 'Leave', sourceUserId, inboxUrl: 'not a url' },
      }),
    ).rejects.toThrow('Invalid URL')
  })

  it('fails a goodbye job that cannot be signed, instead of blaming its server', async () => {
    const captured = stubActivityPubSocketForTest()
    const { activityId, inboxUrl, sourceUserId } = await createDelivery()
    await breakActorKey(sourceUserId)
    await updateUserFields(sourceUserId, { is_fediverse_federation_enabled: false })

    await expect(
      processDeliverActivityJob({
        data: { activityId, activityType: 'Leave', sourceUserId, inboxUrl },
      }),
    ).rejects.toBeInstanceOf(DeliverySigningError)
    expect(captured).toEqual([])
  })

  it('tries once more, then gives up, when a retry waited behind a dead server', async () => {
    stubActivityPubSocketForTest(() => new Response(null, { status: 503 }))
    const data = await createDelivery()

    const fresh = processRetryDeliveryJob({ data, timestamp: Date.now() })
    await expect(fresh).rejects.toMatchObject({ status: 503 })
    const late = processRetryDeliveryJob({ data, timestamp: Date.now() - 18 * HOUR_MS })
    await expect(late).rejects.toBeInstanceOf(UnrecoverableError)
    await expect(late).rejects.toMatchObject({ cause: { status: 503 } })
  })
})
