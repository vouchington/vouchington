import { randomUUID } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { readAllQueueJobs, readEnqueuedJob } from '../../../test-helpers/queue-jobs.mts'
import { enqueueDeliverAcceptActivity } from './delivery.mts'
import { backgroundQueue as activitypub } from '@voucha/test-helpers/shared-background-queue'

describe('ActivityPub delivery enqueues', () => {
  describe('Accept activity id', () => {
    async function enqueueAccept(sourceId: string, followId: string) {
      return readEnqueuedJob(
        activitypub,
        await enqueueDeliverAcceptActivity({
          sourceUserId: sourceId,
          inboxUrl: `https://${randomUUID()}.example/inbox`,
          followActivityId: followId,
          followActorUri: 'https://remote.example/users/alice',
        }),
      )
    }

    it('is stable for one local user acknowledging one inbound Follow', async () => {
      const sourceUserId = randomUUID()
      const followActivityId = `https://remote.example/activities/${randomUUID()}`
      const first = await enqueueAccept(sourceUserId, followActivityId)
      const id = (first.data as { activityId: string }).activityId

      expect(id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/)
      await first.remove()
      const repeat = await enqueueAccept(sourceUserId, followActivityId)
      expect((repeat.data as { activityId: string }).activityId).toBe(id)
    })

    it('differs for another Follow or another local user so no Accept is mistaken for a repeat', async () => {
      const sourceUserId = randomUUID()
      const followActivityId = `https://remote.example/activities/${randomUUID()}`
      const first = await enqueueAccept(sourceUserId, followActivityId)
      const id = (first.data as { activityId: string }).activityId
      const anotherFollow = await enqueueAccept(
        sourceUserId,
        `https://remote.example/activities/${randomUUID()}`,
      )
      expect((anotherFollow.data as { activityId: string }).activityId).not.toBe(id)
      await first.remove()
      const anotherUser = await enqueueAccept(randomUUID(), followActivityId)
      expect((anotherUser.data as { activityId: string }).activityId).not.toBe(id)
    })

    it('is the activity id carried by the one job queued for a repeated Follow', async () => {
      const input = {
        sourceUserId: randomUUID(),
        inboxUrl: `https://${randomUUID()}.example/inbox`,
        followActivityId: `https://remote.example/activities/${randomUUID()}`,
        followActorUri: 'https://remote.example/users/alice',
      }

      await enqueueDeliverAcceptActivity(input)
      await enqueueDeliverAcceptActivity(input)

      const jobs = (await readAllQueueJobs(activitypub)).filter(
        job => (job.data as { inboxUrl?: string }).inboxUrl === input.inboxUrl,
      )
      expect(jobs).toHaveLength(1)
      expect(jobs[0]!.opts).toMatchObject({
        priority: 10,
        ordering: { key: 'activitypub:outbound', concurrency: 5 },
        deduplication: { id: `deliver_accept__${input.followActivityId}`, mode: 'simple' },
      })
      expect(jobs[0]!.data).toEqual({
        ...input,
        activityType: 'Accept',
        activityId: expect.stringMatching(
          /^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
        ),
      })
    })
  })
})
