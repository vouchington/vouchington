import { describe, expect, it } from 'vitest'
import {
  COPYRIGHT_CASE_PURGE_JOB_NAME,
  copyrightCasePurgeJobId,
  getCopyrightCasePurgeJobOptions,
} from '@queues/psql/config'
import type { CopyrightCasePurgeJobData } from '@queues/psql/types'
import { workerQueueConnection, workerQueuePrefix } from '@data-stores/valkey-core/glide-mq-client'
import { startRealGlideBackgroundLifecycle } from '@voucha/test-helpers/real-glide-background-lifecycle'
import { useAutomaticProvisionalWithholding } from '@voucha/test-helpers/services/copyright-notices/automatic-withholding'
import { createRetentionEmailCase } from '@voucha/test-helpers/services/copyright-notices/retention-email-case'
import { useCopyrightEvidenceBucket } from '@voucha/test-helpers/services/copyright-notices/retention-evidence-bucket'
import {
  publishCopyrightCasePurgeCoverage,
  readCopyrightCasePurgeFixture,
  settleCopyrightCasePurgeFixtureActions,
  useCopyrightCasePurgePageSize,
} from '@voucha/test-helpers/services/copyright-notices/retention-case-purge-fixture'
import { purgeCopyrightCase } from '@services/copyright-notices/retention-case-purge-page'
import { processCopyrightCasePurge } from './copyright-case-purge.mts'
import type { Job } from 'glide-mq'

describe('copyright case purge job', () => {
  useAutomaticProvisionalWithholding()
  const bucket = useCopyrightEvidenceBucket()
  const setPageSize = useCopyrightCasePurgePageSize()

  it('uses one stable job to delete all evidence versions and the case', async () => {
    await setPageSize(1)
    const entry = await createRetentionEmailCase()
    await settleCopyrightCasePurgeFixtureActions(entry.noticeId)
    await publishCopyrightCasePurgeCoverage(entry.noticeId)
    for (const key of entry.evidenceKeys) await bucket.put(key, { versions: 3, deleteMarker: true })
    const now = new Date('2100-01-01T12:00:00.000Z')
    const worker = await startRealGlideBackgroundLifecycle({
      queueNamePrefix: 'copyright_case_purge',
      connection: { connection: workerQueueConnection, prefix: workerQueuePrefix },
      processor: job => processCopyrightCasePurge(job as Job<CopyrightCasePurgeJobData>, now),
    })
    try {
      const job = await worker.add(
        {
          name: COPYRIGHT_CASE_PURGE_JOB_NAME,
          options: getCopyrightCasePurgeJobOptions(entry.noticeId),
        },
        { noticeId: entry.noticeId },
      )
      expect(job.id).toBe(copyrightCasePurgeJobId(entry.noticeId))
      await worker.activated(job, 4)
      await expect(worker.settled(job)).resolves.toBe('completed')
      expect(await readCopyrightCasePurgeFixture(entry.noticeId)).toMatchObject({
        live: false,
        retained: false,
        partyCount: 0,
        artifactCount: 0,
        submissionCount: 0,
      })
      expect(await bucket.countVersions(entry.evidenceKeys[0]!)).toBe(0)
      await expect(purgeCopyrightCase(entry.noticeId, now)).resolves.toBe(false)
    } finally {
      await worker.close()
    }
  })
})
