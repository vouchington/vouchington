import { describe, expect, it, onTestFinished } from 'vitest'
import { createPostProofExpirySweepFixture } from '@voucha/test-helpers/post-proof-expiry-sweep'
import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'
import { rejectNextPostgresTransactionForTest } from '@voucha/test-helpers/injected-failures'
import { readAllQueueJobs, readEnqueuedJob } from '@voucha/test-helpers/queue-jobs'
import { enqueuePostProofExpiry } from '@queues/notifications/enqueues/post-proof-expiry'
import { removeQueuedJobsById } from '@voucha/test-helpers/shared-queue-cleanup'
import { background } from '@queues/background/queues'
import { notificationsWorkConfig } from '@services/notifications/work-limits'
import { readProofExpiryCandidates } from '@services/posts/proof-expiry-candidates'
import { getTestModerationReportStatus } from '@voucha/test-helpers/entities/moderation-reports'
import type { PostProofExpiryData } from '@queues/background/enqueues/notifications-domain'
import { processPostProofExpiry } from './post-proof-expiry.mts'

const jobName = 'notifications.processPostProofExpiry'

describe('proof expiry sweep', () => {
  it('enqueues a continuation with its cursor and bounded dispatcher options', async () => {
    const data = {
      evaluatedAt: new Date().toISOString(),
      after: { deadline: new Date().toISOString(), id: crypto.randomUUID() },
    }
    const job = await readEnqueuedJob(background, await enqueuePostProofExpiry(data))
    onTestFinished(async () => removeQueuedJobsById(background, [job.id]))
    expect(job.name).toBe('notifications.processPostProofExpiry')
    expect(job.data).toEqual(data)
    expect(job.opts.ordering).toMatchObject({
      key: 'notifications:post-proof-expiry',
      concurrency: 1,
    })
  })

  it('continues beyond held and failed requests and resumes from the exact cursor', async () => {
    const fixture = await createPostProofExpirySweepFixture()
    onTestFinished(fixture.cleanup)
    onTestFinished(
      overrideDynamicConfigFieldsForTest(notificationsWorkConfig, {
        post_proof_expiry_page_size: 2,
      }),
    )
    const { items, evaluatedAt, before } = fixture
    const start = { deadline: before, id: '00000000-0000-0000-0000-000000000000' }
    const candidates = await readProofExpiryCandidates({ evaluatedAt, after: start, limit: 2 })
    expect(candidates.map(row => [row.id, row.eligible])).toEqual([
      [items[0]!.reportId, false],
      [items[1]!.reportId, true],
    ])
    const continuationJobs = async () =>
      (await readAllQueueJobs(background)).filter(
        job =>
          job.name === jobName &&
          (job.data as PostProofExpiryData).after?.id === items[1]!.reportId,
      )
    onTestFinished(async () =>
      removeQueuedJobsById(
        background,
        (await continuationJobs()).map(job => job.id),
      ),
    )
    const failure = new Error('injected expiry transaction failure')
    onTestFinished(rejectNextPostgresTransactionForTest(failure))
    const first = await processPostProofExpiry({ evaluatedAt, after: start }).catch(
      (err: unknown) => err,
    )
    expect(first).toBeInstanceOf(AggregateError)
    expect((first as AggregateError).errors).toEqual([failure])
    const continuation = (await continuationJobs())[0]?.data as PostProofExpiryData
    expect(continuation).toEqual({
      evaluatedAt,
      after: { deadline: candidates[1]!.deadline, id: items[1]!.reportId },
    })
    await expect(processPostProofExpiry(continuation)).resolves.toEqual({
      scanned: 1,
      hasMore: false,
    })
    await expect(getTestModerationReportStatus(items[2]!.reportId)).resolves.toBe('actioned')
    await expect(getTestModerationReportStatus(items[1]!.reportId)).resolves.toBe('pending')
    await expect(processPostProofExpiry({ evaluatedAt, after: start })).resolves.toMatchObject({
      scanned: 2,
    })
    await expect(getTestModerationReportStatus(items[1]!.reportId)).resolves.toBe('actioned')
  })
})
