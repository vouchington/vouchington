import type { CopyrightCasePurgeJobData } from '@queues/psql/types'
import { purgeCopyrightCase } from '@services/copyright-notices/retention-case-purge-page'
import type { Job } from 'glide-mq'

/** A failed transaction retries the whole case through the job's native retry policy. */
export function processCopyrightCasePurge(job: Pick<Job<CopyrightCasePurgeJobData>, 'data'>) {
  return purgeCopyrightCase(job.data.noticeId)
}
