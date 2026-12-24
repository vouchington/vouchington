import { randomUUID } from 'node:crypto'
import type { Job } from 'glide-mq'
import { afterAll, describe, expect, it, vi } from 'vitest'
import { workerQueueConnection, workerQueuePrefix } from '@data-stores/valkey-core/glide-mq-client'
import { closeAndUnregisterGlideMQInstance } from '@data-stores/valkey-glide-mq'
import { enqueueBulkDeliverPublishedActivity } from '@queues/activitypub/enqueues/publishing'
import { deliveryKey, type PostDeliveryData } from '@queues/activitypub/enqueues/waiting-delivery'
import { BACKGROUND_QUEUE_NAME } from '@queues/background/config'
import type { DeliverActivityData } from '@queues/background/enqueues/activitypub-domain'
import {
  ACTIVITYPUB_DELIVER_ACTIVITY_JOB,
  ACTIVITYPUB_HELD_DELIVERY_JOB,
  ACTIVITYPUB_RETRY_DELIVERY_JOB,
} from '@queues/background/enqueues/activitypub-jobs'
import { BACKGROUND_ORDERING_CAPS } from '@queues/background/enqueues/ordering-caps'
import { background } from '@queues/background/queues'
import { syncPostPublication } from '@services/activitypub-delivery'
import { stubActivityPubSocketForTest } from '@voucha/test-helpers/activitypub-outbound-fixtures'
import {
  createPublishingMember,
  insertPublishablePost,
  setTestPostReview,
} from '@voucha/test-helpers/activitypub-publishing-fixtures'
import { startBackgroundHarness } from '@voucha/test-helpers/real-glide-background'
import { createBackgroundProcessor } from '../../background/processors.mts'
import {
  processDeliverActivityJob,
  processHeldDeliveryJob,
  processRetryDeliveryJob,
} from '../processors/delivery-jobs.mts'

// A random Valkey database gives this file a private `voucha_qdb_<n>` queue namespace.
vi.hoisted(() => {
  const url = new URL(process.env.VALKEY_URL || 'redis://localhost:6379')
  url.pathname = String(crypto.getRandomValues(new Uint32Array(1))[0])
  vi.stubEnv('VALKEY_WORKER_QUEUE_URL', url.toString())
})
vi.mock<typeof import('glide-mq')>(import('glide-mq'), async importOriginal => importOriginal())

const SLOTS = BACKGROUND_ORDERING_CAPS['activitypub:outbound']

describe('deliveries that have to wait', () => {
  afterAll(() => closeAndUnregisterGlideMQInstance(background))

  async function publishTo(hosts: string[]) {
    const member = await createPublishingMember()
    const postId = await insertPublishablePost(member.id)
    const publication = (await syncPostPublication(postId))!
    const deliveries = hosts.map(host => ({
      activityId: publication.activity_id,
      activityType: 'Create' as const,
      sourceUserId: member.id,
      inboxUrl: `https://${host}/inbox`,
      postId,
    }))
    return { postId, deliveries, enqueue: () => enqueueBulkDeliverPublishedActivity(deliveries) }
  }
  const servers = (kind: string) =>
    Array.from({ length: SLOTS }, () => `${kind}-${randomUUID()}.example`)

  it.each(['failing', 'held'] as const)(
    'sends to other servers while as many deliveries are %s as the shared lane has slots',
    async kind => {
      const captured = stubActivityPubSocketForTest(
        url => new Response(null, { status: url.includes('failing-') ? 503 : 202 }),
      )
      const waiting = await publishTo(servers(kind))
      if (kind === 'held') await setTestPostReview(waiting.postId, 'in_review')
      const healthy = await publishTo([`healthy-${randomUUID()}.example`])
      const harness = await startBackgroundHarness({
        connection: { connection: workerQueueConnection, prefix: workerQueuePrefix },
        queueName: BACKGROUND_QUEUE_NAME,
        createProcessor: createBackgroundProcessor,
        bodies: {
          [ACTIVITYPUB_DELIVER_ACTIVITY_JOB.name]: job =>
            processDeliverActivityJob(job as Job<DeliverActivityData>),
          [ACTIVITYPUB_RETRY_DELIVERY_JOB.name]: job =>
            processRetryDeliveryJob(job as Job<DeliverActivityData>),
          [ACTIVITYPUB_HELD_DELIVERY_JOB.name]: job =>
            processHeldDeliveryJob(job as Job<PostDeliveryData>),
        },
      })
      try {
        const waitingJobs = await waiting.enqueue()
        await Promise.all(waitingJobs.map(job => harness.settled(job)))
        // Added last, so it finds every waiting delivery already parked.
        const [healthyJob] = await healthy.enqueue()
        await expect(harness.settled(healthyJob!)).resolves.toBe('completed')
        expect(captured.at(-1)?.url).toContain('healthy-')
        const prefix = kind === 'held' ? 'ap-held' : 'ap-retry'
        const kept = await Promise.all(
          waiting.deliveries.map(data => background.getJob(`${prefix}__${deliveryKey(data)}`)),
        )
        expect(kept.map(job => job?.data)).toEqual(waiting.deliveries)
      } finally {
        await harness.close()
      }
    },
  )
})
