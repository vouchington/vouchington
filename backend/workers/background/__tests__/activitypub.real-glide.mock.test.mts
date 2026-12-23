import { SES_INBOUND_PROCESS_JOB } from '@queues/background/enqueues/ses-inbound-jobs'
import { randomUUID } from 'node:crypto'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { workerQueueConnection, workerQueuePrefix } from '@data-stores/valkey-core/glide-mq-client'
import {
  ACTIVITYPUB_DELIVER_ACTIVITY_JOB,
  ACTIVITYPUB_RETRY_DELIVERY_JOB,
} from '@queues/background/enqueues/activitypub-jobs'
import { getOrCreateActorKeyPair } from '@services/ap-actor-keys'
import { updateUserFields } from '@services/users'
import {
  processDeliverActivityJob,
  processRetryDeliveryJob,
} from '@workers/activitypub/processors/delivery-jobs'
import { createTestUserDirect } from '@voucha/test-helpers'
import {
  isCapturedActivityPubRequestSigned,
  stubActivityPubSocketForTest,
} from '@voucha/test-helpers/activitypub-outbound-fixtures'
import {
  startBackgroundHarness,
  type BackgroundHarness,
} from '@voucha/test-helpers/real-glide-background'
import { createBackgroundProcessor } from '../processors.mts'

vi.mock<typeof import('glide-mq')>(import('glide-mq'), async importOriginal => importOriginal())

const connection = { connection: workerQueueConnection, prefix: workerQueuePrefix }

async function createFederatedUser() {
  const user = await createTestUserDirect()
  await updateUserFields(user.id, { is_fediverse_federation_enabled: true })
  return user
}

describe('activitypub through the production background processor', () => {
  let harness: BackgroundHarness | undefined
  /** Resolves each time the production processor has finished with a job, however it ended. */
  let processed: PromiseWithResolvers<void>

  afterEach(async () => {
    await harness?.close()
    harness = undefined
  })

  async function start(): Promise<BackgroundHarness> {
    processed = Promise.withResolvers<void>()
    harness = await startBackgroundHarness({
      connection,
      createProcessor: handlers => {
        const processor = createBackgroundProcessor(handlers)
        return async job => {
          try {
            return await processor(job)
          } finally {
            processed.resolve()
          }
        }
      },
      bodies: {
        [ACTIVITYPUB_DELIVER_ACTIVITY_JOB.name]: job => processDeliverActivityJob(job),
        [ACTIVITYPUB_RETRY_DELIVERY_JOB.name]: job => processRetryDeliveryJob(job),
      },
    })
    return harness
  }

  /**
   * The worker applies a job's deferral after its processor returns, and this worker runs one job at
   * a time, so a job added afterwards that has completed proves the deferral was already applied.
   */
  async function afterDeferralApplied(started: BackgroundHarness): Promise<void> {
    const sentinel = await started.add(SES_INBOUND_PROCESS_JOB, {
      sesMessageId: `sentinel-${randomUUID()}`,
      objectKey: 'copyright-incoming/sentinel',
    })
    await expect(started.settled(sentinel)).resolves.toBe('completed')
  }

  it('delivers a signed activity through the external socket boundary', async () => {
    const source = await createFederatedUser()
    const { public_key_pem: publicKeyPem } = await getOrCreateActorKeyPair(source.id)
    const inboxUrl = `https://remote-${randomUUID()}.example/inbox`
    const captured = stubActivityPubSocketForTest()
    const started = await start()
    const deliver = await started.add(
      ACTIVITYPUB_DELIVER_ACTIVITY_JOB,
      {
        activityId: randomUUID(),
        activityType: 'Accept',
        sourceUserId: source.id,
        inboxUrl,
        followActivityId: randomUUID(),
        followActorUri: `https://remote-${randomUUID()}.example/users/follower`,
      },
      { attempts: 1 },
    )
    await expect(started.settled(deliver)).resolves.toBe('completed')
    expect((await started.queue.getJob(deliver.id))?.returnvalue).toEqual({ delivered: true })
    expect(captured).toHaveLength(1)
    expect(captured[0]!.url).toBe(inboxUrl)
    expect(isCapturedActivityPubRequestSigned(captured[0]!, publicKeyPem)).toBe(true)
  })

  it('defers a remote 429 through the shared worker without consuming an attempt', async () => {
    const source = await createFederatedUser()
    await getOrCreateActorKeyPair(source.id)
    const captured = stubActivityPubSocketForTest(
      () => new Response(null, { status: 429, headers: { 'Retry-After': '120' } }),
    )
    const started = await start()
    const job = await started.add(
      ACTIVITYPUB_RETRY_DELIVERY_JOB,
      {
        activityId: randomUUID(),
        activityType: 'Accept',
        sourceUserId: source.id,
        inboxUrl: `https://remote-${randomUUID()}.example/inbox`,
        followActivityId: randomUUID(),
        followActorUri: `https://remote-${randomUUID()}.example/users/follower`,
      },
      { attempts: 5 },
    )
    await started.activated(job, 1)
    await processed.promise
    await afterDeferralApplied(started)
    const delayed = await started.queue.getJob(job.id)
    expect(await delayed?.getState()).toBe('delayed')
    expect(delayed?.attemptsMade).toBe(0)
    expect(captured).toHaveLength(1)
  })

  it('runs a delivery job through its processor', async () => {
    const started = await start()
    const job = await started.add(
      ACTIVITYPUB_DELIVER_ACTIVITY_JOB,
      {
        activityId: randomUUID(),
        activityType: 'Accept',
        sourceUserId: randomUUID(),
        inboxUrl: 'https://remote.example.test/inbox',
        followActivityId: randomUUID(),
        followActorUri: 'https://remote.example.test/actor',
      },
      { attempts: 1 },
    )
    await expect(started.settled(job)).resolves.toBe('completed')
    expect((await started.queue.getJob(job.id))?.returnvalue).toEqual({
      delivered: false,
      reason: 'federation-disabled',
    })
  })
})
