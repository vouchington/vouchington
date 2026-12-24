import { randomUUID } from 'node:crypto'
import type { Job } from 'glide-mq'
import { afterAll, describe, expect, it, onTestFinished, vi } from 'vitest'
import { workerQueueConnection, workerQueuePrefix } from '@data-stores/valkey-core/glide-mq-client'
import { closeAndUnregisterGlideMQInstance } from '@data-stores/valkey-glide-mq'
import { pagedDispatchConfig } from '@data-stores/valkey-glide-mq/paged-dispatcher-config'
import {
  distributionJobId,
  enqueueBulkDistributeActivity,
  type DistributeActivityData,
} from '@queues/activitypub/enqueues/publishing'
import { BACKGROUND_QUEUE_NAME } from '@queues/background/config'
import {
  ACTIVITYPUB_DELIVER_ACTIVITY_JOB,
  ACTIVITYPUB_DISTRIBUTE_ACTIVITY_JOB,
} from '@queues/background/enqueues/activitypub-jobs'
import { background } from '@queues/background/queues'
import { recordRecipientInbox } from '@services/activitypub-delivery'
import { createTestUserDirect } from '@voucha/test-helpers'
import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'
import { startBackgroundHarness } from '@voucha/test-helpers/real-glide-background'
import { waitForRealGlideEvent } from '@voucha/test-helpers/real-glide-terminal-deadline'
import { createBackgroundProcessor } from '../../background/processors.mts'
import { processDistributeActivityJob } from '../processors.mts'

// A random Valkey database gives this file a private `voucha_qdb_<n>` queue namespace.
vi.hoisted(() => {
  const url = new URL(process.env.VALKEY_URL || 'redis://localhost:6379')
  url.pathname = String(crypto.getRandomValues(new Uint32Array(1))[0])
  vi.stubEnv('VALKEY_WORKER_QUEUE_URL', url.toString())
})
vi.mock<typeof import('glide-mq')>(import('glide-mq'), async importOriginal => importOriginal())

describe('retrying a departure', () => {
  afterAll(() => closeAndUnregisterGlideMQInstance(background))

  it('reaches every server again while finished records of the last run remain', async () => {
    onTestFinished(
      overrideDynamicConfigFieldsForTest(pagedDispatchConfig, { activitypub_page_size: 2 }),
    )
    const member = await createTestUserDirect()
    const inboxUrls = [1, 2, 3].map(() => `https://${randomUUID()}.example/inbox`)
    for (const inboxUrl of inboxUrls) await recordRecipientInbox(member.id, inboxUrl)

    const sent = vi.fn<(job: { id: string; inboxUrl: string }) => void>()
    const sentJobs = () => sent.mock.calls.map(([job]) => job)
    let onSent = () => {}
    const harness = await startBackgroundHarness({
      connection: { connection: workerQueueConnection, prefix: workerQueuePrefix },
      queueName: BACKGROUND_QUEUE_NAME,
      createProcessor: createBackgroundProcessor,
      bodies: {
        [ACTIVITYPUB_DISTRIBUTE_ACTIVITY_JOB.name]: job =>
          processDistributeActivityJob(job as Job<DistributeActivityData>),
        // The job ends without an answer from the server, so the server stays recorded.
        [ACTIVITYPUB_DELIVER_ACTIVITY_JOB.name]: job => {
          sent({ id: job.id, inboxUrl: (job.data as { inboxUrl: string }).inboxUrl })
          onSent()
        },
      },
    })
    const farewell = { kind: 'farewell' as const, userId: member.id }
    async function runFarewell(expectedTotal: number) {
      const reached = Promise.withResolvers<void>()
      onSent = () => {
        if (sent.mock.calls.length === expectedTotal) reached.resolve()
      }
      await enqueueBulkDistributeActivity([farewell])
      await waitForRealGlideEvent(reached.promise, `${expectedTotal} deliveries`)
    }

    await runFarewell(3)
    await Promise.all([
      ...sentJobs().map(job => harness.settled(job)),
      harness.settled({ id: distributionJobId(farewell) }),
      harness.settled({ id: distributionJobId({ ...farewell, page: 1 }) }),
    ])
    await runFarewell(6)

    expect(
      sentJobs()
        .slice(3)
        .map(job => job.inboxUrl)
        .toSorted(),
    ).toEqual(inboxUrls.toSorted())
  })
})
