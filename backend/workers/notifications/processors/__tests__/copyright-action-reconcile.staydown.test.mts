import { randomInt } from 'node:crypto'
import { describe, expect, it, onTestFinished } from 'vitest'
import { background } from '@queues/background/queues'
import type { CopyrightActionReconcileData } from '@queues/notifications/types'
import { copyrightSweepConfig } from '@services/copyright-notices/work-limits'
import { createTestUser } from '@voucha/test-helpers'
import {
  insertTestImageForStaydownSha256,
  readCopyrightStaydownEntries,
  readCopyrightStaydownMatches,
  readImageSha256ForStaydownTest,
} from '@voucha/test-helpers/data-stores/psql/copyright-staydown'
import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'
import { rejectNextPostgresTransactionForTest } from '@voucha/test-helpers/injected-failures'
import { readAllQueueJobs } from '@voucha/test-helpers/queue-jobs'
import { createRestrictedStaydownCase } from '@voucha/test-helpers/services/copyright-notices/staydown-fixture'
import { removeQueuedJobsById } from '@voucha/test-helpers/shared-queue-cleanup'
import { copyrightActionReconcileProcessors as stages } from '../copyright-action-reconcile.mts'

async function readStaydownContinuations(evaluatedAt: string) {
  return (await readAllQueueJobs(background)).filter(
    job =>
      job.name === 'notifications.processReconcileCopyrightStaydownExactMatches' &&
      (job.data as CopyrightActionReconcileData).evaluatedAt === evaluatedAt,
  )
}

describe('copyright action reconcile staydown stage', () => {
  it('keeps a failed staydown entry pending and records exact copy matches on retry', async () => {
    const staydownCase = await createRestrictedStaydownCase()
    const [entry] = await readCopyrightStaydownEntries(staydownCase.noticeId)
    const sha = await readImageSha256ForStaydownTest(staydownCase.imageIds[0]!)
    const uploader = await createTestUser()
    const copy = await insertTestImageForStaydownSha256(uploader.id, sha)

    const failure = new Error('staydown backfill transaction failed')
    onTestFinished(rejectNextPostgresTransactionForTest(failure))
    const failed = await stages.staydown({}, [entry!.id]).catch((err: unknown) => err)
    expect(failed).toBeInstanceOf(AggregateError)
    expect((failed as AggregateError).errors).toEqual([failure])
    const [pending] = await readCopyrightStaydownEntries(staydownCase.noticeId)
    expect(pending?.exact_backfill_completed_at).toBeNull()

    const result = await stages.staydown({}, [entry!.id])
    expect(result).toEqual({ enqueued: 0, hasMore: false })

    const [done] = await readCopyrightStaydownEntries(staydownCase.noticeId)
    expect(done?.exact_backfill_completed_at).toBeInstanceOf(Date)
    expect(await readCopyrightStaydownMatches(staydownCase.noticeId)).toEqual([
      expect.objectContaining({ image_id: copy, match_kind: 'exact' }),
    ])
  })

  it('queues a new job for every remaining page of a widely copied file', async () => {
    onTestFinished(
      overrideDynamicConfigFieldsForTest(copyrightSweepConfig, {
        staydown_batch_size: 1,
        staydown_max_batches_per_run: 1,
      }),
    )
    const staydownCase = await createRestrictedStaydownCase()
    const [entry] = await readCopyrightStaydownEntries(staydownCase.noticeId)
    const sha = await readImageSha256ForStaydownTest(staydownCase.imageIds[0]!)
    const uploaders = await Promise.all([createTestUser(), createTestUser(), createTestUser()])
    const copies = await Promise.all(
      uploaders.map(uploader => insertTestImageForStaydownSha256(uploader.id, sha)),
    )
    const evaluatedAt = new Date(Date.UTC(2031, 0, 1) + randomInt(1_000_000_000)).toISOString()
    onTestFinished(async () => {
      const jobs = await readStaydownContinuations(evaluatedAt)
      await removeQueuedJobsById(
        background,
        jobs.map(job => job.id),
      )
    })
    const more = { enqueued: 0, hasMore: true }

    await expect(stages.staydown({ evaluatedAt }, [entry!.id])).resolves.toEqual(more)
    const [first] = await readStaydownContinuations(evaluatedAt)
    const continuation = first?.data as CopyrightActionReconcileData
    await expect(stages.staydown(continuation, [entry!.id])).resolves.toEqual(more)
    const passes = (await readStaydownContinuations(evaluatedAt)).map(
      job => (job.data as CopyrightActionReconcileData).pass,
    )
    expect(passes).toHaveLength(2)
    expect(new Set(passes)).toEqual(new Set([1, 2]))

    await stages.staydown({ evaluatedAt, pass: 2 }, [entry!.id])
    await stages.staydown({ evaluatedAt, pass: 3 }, [entry!.id])
    const matches = await readCopyrightStaydownMatches(staydownCase.noticeId)
    expect(matches.map(match => match.image_id).toSorted()).toEqual(copies.toSorted())
  })
})
