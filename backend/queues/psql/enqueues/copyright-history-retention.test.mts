import { describe, expect, it, onTestFinished } from 'vitest'
import { COPYRIGHT_HISTORY_RETENTION_JOB_NAME } from '@queues/psql/config'
import { psql } from '@queues/psql/queues'
import { readEnqueuedJob } from '@voucha/test-helpers/queue-jobs'
import { copyrightHistoryRetentionSchedules } from './copyright-history-retention.mts'

describe('copyright history retention schedules', () => {
  it.each(copyrightHistoryRetentionSchedules())(
    'manual trigger for $schedulerId admits a job on its family lane',
    async entry => {
      const surface = entry.operatorSurfaces.find(candidate => candidate.kind === 'scheduled-jobs')
      if (!surface || surface.kind !== 'scheduled-jobs') {
        throw new Error(`Missing scheduled operator trigger for ${entry.schedulerId}`)
      }
      const family =
        entry.schedulerId === 'copyright-repeat-review-retention'
          ? 'repeatReviews'
          : 'deliveryReplay'
      expect(entry.template.data).toEqual({ family })
      const job = await readEnqueuedJob(psql, await surface.trigger())
      onTestFinished(async () => {
        await (await psql.getJob(job.id))?.remove()
      })

      expect(job).toMatchObject({
        name: COPYRIGHT_HISTORY_RETENTION_JOB_NAME,
        data: { family },
        opts: { ordering: { key: `copyright:history-retention:${family}`, concurrency: 1 } },
      })
    },
  )
})
