import {
  DATA_RETENTION_JOB_NAME,
  OPERATIONAL_TOMBSTONE_RETENTION_JOB_NAME,
} from '@queues/psql/config'
import { deferPostgresConnectionTimeout } from '@vouchington/queue-errors'
import type { Job } from 'glide-mq'
import {
  OPERATIONAL_TOMBSTONE_FAMILIES,
  type OperationalTombstoneFamily,
  type PsqlJob,
} from '@queues/psql/types'

/** Only the daily seed starts family jobs. */
export function admitsDailyRetentionResults(job: PsqlJob): boolean {
  return (
    job.name === DATA_RETENTION_JOB_NAME && job.data.cadence !== 'monthly' && !job.data.continuation
  )
}

/** Registers retained routing and the daily completion gate around the actual maintenance port. */
export function createPsqlRetentionDispatcher({
  processRetained,
  processDefault,
  admit,
}: {
  processRetained: (
    job: Extract<PsqlJob, { name: typeof OPERATIONAL_TOMBSTONE_RETENTION_JOB_NAME }>,
  ) => Promise<unknown>
  processDefault: (job: PsqlJob) => Promise<unknown>
  admit: (families: OperationalTombstoneFamily[]) => Promise<unknown>
}) {
  return (job: Job) =>
    deferPostgresConnectionTimeout(job, async () => {
      const typedJob = job as PsqlJob
      if (typedJob.name === OPERATIONAL_TOMBSTONE_RETENTION_JOB_NAME)
        return processRetained(typedJob)
      const result = await processDefault(typedJob)
      if (admitsDailyRetentionResults(typedJob)) await admit([...OPERATIONAL_TOMBSTONE_FAMILIES])
      return result
    })
}
